import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { HandleDeadLetterUseCase } from '../../../application/use-cases/handle-dead-letter.use-case';
import type { HandleNoticeUseCase } from '../../../application/use-cases/handle-notice.use-case';
import type { SweepDueCompensationsUseCase } from '../../../application/use-cases/sweep-due-compensations.use-case';
import { describeError } from '../../../domain/error-detail';

export interface WorkerRoutesDeps {
  readonly handleNotice: HandleNoticeUseCase;
  readonly handleDeadLetter: HandleDeadLetterUseCase;
  readonly sweepDueCompensations: SweepDueCompensationsUseCase;
}

/** Failures of third parties never get here: they are scheduled in the database. */
function sendUnavailable(request: FastifyRequest, reply: FastifyReply, error: unknown): FastifyReply {
  request.log.error({ reason: describeError(error) }, 'The request could not be attended');
  return reply.code(503).send({ error: 'SERVICE_UNAVAILABLE' });
}

export function registerWorkerRoutes(app: FastifyInstance, deps: WorkerRoutesDeps): void {
  // 204 means "attended", not "purchased". With 503, Pub/Sub delivers the notice again.
  app.post('/pubsub/compensation-requested', async (request, reply) => {
    try {
      await deps.handleNotice.execute(request.body);
      return await reply.code(204).send();
    } catch (error: unknown) {
      return sendUnavailable(request, reply, error);
    }
  });

  app.post('/pubsub/dead-letter', async (request, reply) => {
    try {
      await deps.handleDeadLetter.execute(request.body);
      return await reply.code(204).send();
    } catch (error: unknown) {
      return sendUnavailable(request, reply, error);
    }
  });

  app.post('/tasks/sweep', async (request, reply) => {
    try {
      return await reply.code(200).send(await deps.sweepDueCompensations.execute());
    } catch (error: unknown) {
      return sendUnavailable(request, reply, error);
    }
  });
}
