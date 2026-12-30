import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { UncertainPurchaseOutcome } from '../../../application/ports/dlq-event.repository';
import {
  type ReprocessDlqEventUseCase,
  ReprocessRejectedError,
  type ReprocessRejection,
} from '../../../application/use-cases/reprocess-dlq-event.use-case';
import { sendUnavailable } from './unavailable';

export interface AdminRoutesDeps {
  readonly reprocessDlqEvent: ReprocessDlqEventUseCase;
}

/** Same limits as the columns of `compensations`. */
const PurchasedSchema = z
  .object({
    kind: z.literal('PURCHASED'),
    txId: z.string().trim().min(1).max(100),
    costAmount: z.number().nonnegative().max(99_999_999),
    costCurrency: z.string().regex(/^[A-Z]{3}$/),
    certificateUrl: z
      .string()
      .url()
      .max(2000)
      .refine((value) => value.startsWith('https://'))
      .nullable(),
  })
  .strict();

const ParamsSchema = z.object({ id: z.string().uuid() });

const BodySchema = z
  .object({
    operatorEmail: z.string().trim().email().max(255),
    outcome: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('NOT_PURCHASED') }).strict(),
        PurchasedSchema,
      ])
      .nullable(),
  })
  .strict();

const STATUS_BY_REJECTION: Readonly<Record<ReprocessRejection, 403 | 404 | 409>> = {
  OPERATOR_NOT_AUTHORIZED: 403,
  EVENT_NOT_FOUND: 404,
  ALREADY_RESOLVED: 409,
  EVENT_WITHOUT_ORDER: 409,
  NOT_IN_CONTINGENCY: 409,
  OUTCOME_REQUIRED: 409,
  OUTCOME_NOT_EXPECTED: 409,
  PURCHASE_ALREADY_USED: 409,
};

function toOutcome(outcome: z.infer<typeof BodySchema>['outcome']): UncertainPurchaseOutcome | null {
  if (outcome?.kind !== 'PURCHASED') {
    return outcome;
  }
  const { txId, costAmount, costCurrency, certificateUrl } = outcome;
  return {
    kind: 'PURCHASED',
    purchase: { txId, txHashes: [], certificateUrl, costAmount, costCurrency },
  };
}

/** Only the panel calls these routes. The use case checks the operator again. */
export function registerAdminRoutes(app: FastifyInstance, deps: AdminRoutesDeps): void {
  app.post('/admin/dlq-events/:id/reprocess', async (request, reply) => {
    const params = ParamsSchema.safeParse(request.params);
    const body = BodySchema.safeParse(request.body);
    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'INVALID_REQUEST' });
    }
    try {
      const result = await deps.reprocessDlqEvent.execute({
        dlqEventId: params.data.id,
        operatorEmail: body.data.operatorEmail,
        outcome: toOutcome(body.data.outcome),
      });
      return await reply.code(200).send(result);
    } catch (error: unknown) {
      return error instanceof ReprocessRejectedError
        ? reply.code(STATUS_BY_REJECTION[error.code]).send({ error: error.code })
        : sendUnavailable(request, reply, error);
    }
  });
}
