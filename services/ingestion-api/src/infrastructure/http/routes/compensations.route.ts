import type { FastifyInstance } from 'fastify';

import type { AuthenticateMerchantUseCase } from '../../../application/use-cases/authenticate-merchant.use-case';
import type { GetCompensationStatusUseCase } from '../../../application/use-cases/get-compensation-status.use-case';
import type { IngestCompensationUseCase } from '../../../application/use-cases/ingest-compensation.use-case';
import { toCompensationHttpResponse } from '../../../domain/entities/compensation';
import { ValidationError } from '../../../domain/errors/domain-error';
import {
  CompensationRequestSchema,
  ExternalOrderIdParamSchema,
} from '../../../domain/schemas/compensation.schema';

export interface CompensationsRouteDeps {
  readonly authenticateMerchant: AuthenticateMerchantUseCase;
  readonly ingestCompensation: IngestCompensationUseCase;
  readonly getCompensationStatus: GetCompensationStatusUseCase;
}

function extractHeader(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value[0];
  }
  return undefined;
}

function getCleanPath(url: string): string {
  const queryIndex = url.indexOf('?');
  return queryIndex === -1 ? url : url.slice(0, queryIndex);
}

export function registerCompensationsRoutes(
  app: FastifyInstance,
  deps: CompensationsRouteDeps,
): void {
  app.post('/v1/compensations', async (request, reply) => {
    const rawBody = request.rawBody ?? '';

    // Steps 1-4: Anti-replay (±300s) -> API Key lookup -> Merchant ACTIVE status -> HMAC-SHA256
    const merchant = await deps.authenticateMerchant.execute({
      apiKey: extractHeader(request.headers['x-api-key']),
      signature: extractHeader(request.headers['x-signature']),
      timestamp: extractHeader(request.headers['x-timestamp']),
      method: request.method,
      requestPath: getCleanPath(request.url),
      rawBody,
    });

    // Step 5: Strict JSON & Zod .strict() validation (after HMAC auth)
    if (request.rawBodyParseError === true) {
      throw new ValidationError(
        'Request body must be valid JSON.',
        [{ field: 'body', message: 'Malformed JSON payload' }],
        'MALFORMED_JSON',
      );
    }

    const parsedBody = CompensationRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      throw new ValidationError(
        'Request payload failed strict schema validation.',
        parsedBody.error.issues.map((issue) => ({
          field: issue.path.length > 0 ? issue.path.join('.') : 'body',
          message: issue.message,
        })),
        'VALIDATION_ERROR',
      );
    }

    // Steps 6-7: Server-side cost, active project, two-tier idempotency, persistence & event publish
    const result = await deps.ingestCompensation.execute(merchant, parsedBody.data);
    const statusCode = result.outcome === 'CREATED' ? 202 : 200;

    return reply.code(statusCode).send(toCompensationHttpResponse(result.record));
  });

  app.get('/v1/compensations/:external_order_id', async (request, reply) => {
    // Steps 1-4: Same HMAC pipeline with raw_body_string = ""
    const merchant = await deps.authenticateMerchant.execute({
      apiKey: extractHeader(request.headers['x-api-key']),
      signature: extractHeader(request.headers['x-signature']),
      timestamp: extractHeader(request.headers['x-timestamp']),
      method: request.method,
      requestPath: getCleanPath(request.url),
      rawBody: '',
    });

    const parsedParams = ExternalOrderIdParamSchema.safeParse(request.params);
    if (!parsedParams.success) {
      throw new ValidationError(
        'Invalid external_order_id path parameter.',
        parsedParams.error.issues.map((issue) => ({
          field: issue.path.length > 0 ? issue.path.join('.') : 'params',
          message: issue.message,
        })),
        'VALIDATION_ERROR',
      );
    }

    const record = await deps.getCompensationStatus.execute(
      merchant,
      parsedParams.data.external_order_id,
    );

    return reply.code(200).send(toCompensationHttpResponse(record));
  });
}
