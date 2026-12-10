import './fastify-types';

import Fastify, { type FastifyInstance } from 'fastify';

import type { AuthenticateMerchantUseCase } from '../../application/use-cases/authenticate-merchant.use-case';
import type { GetCompensationStatusUseCase } from '../../application/use-cases/get-compensation-status.use-case';
import type { IngestCompensationUseCase } from '../../application/use-cases/ingest-compensation.use-case';
import { registerGlobalErrorHandler } from './error-handler';
import { registerCompensationsRoutes } from './routes/compensations.route';
import { registerHealthRoute } from './routes/health.route';

export interface BuildServerDeps {
  readonly logLevel?: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  readonly checkDatabase: () => Promise<boolean>;
  readonly authenticateMerchant: AuthenticateMerchantUseCase;
  readonly ingestCompensation: IngestCompensationUseCase;
  readonly getCompensationStatus: GetCompensationStatusUseCase;
}

export function buildServer(deps: BuildServerDeps): FastifyInstance {
  const app = Fastify({
    logger: {
      level: deps.logLevel ?? 'info',
      redact: {
        paths: [
          'req.headers["x-signature"]',
          'req.headers["x-api-key"]',
          'req.headers.authorization',
          '*.secret',
          '*.secretKeyEncrypted',
          '*.databaseUrl',
        ],
        censor: '[REDACTED]',
      },
    },
    trustProxy: true,
    bodyLimit: 1024 * 1024, // 1 MiB ceiling for checkout payloads
  });

  // Preserve exact rawBody UTF-8 bytes for HMAC verification before JSON parsing.
  // Defer malformed JSON errors until after HMAC authentication so unauthenticated
  // requests with broken JSON fail fast with 401 rather than leaking parser behavior.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (request, body: string, done) => {
      request.rawBody = body;

      if (body.trim().length === 0) {
        request.rawBodyParseError = true;
        done(null, undefined);
        return;
      }

      try {
        const parsed: unknown = JSON.parse(body);
        request.rawBodyParseError = false;
        done(null, parsed);
      } catch {
        request.rawBodyParseError = true;
        done(null, undefined);
      }
    },
  );

  app.setErrorHandler(registerGlobalErrorHandler);

  registerHealthRoute(app, {
    checkDatabase: deps.checkDatabase,
  });

  registerCompensationsRoutes(app, {
    authenticateMerchant: deps.authenticateMerchant,
    ingestCompensation: deps.ingestCompensation,
    getCompensationStatus: deps.getCompensationStatus,
  });

  return app;
}
