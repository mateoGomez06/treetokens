import type { FastifyReply, FastifyRequest } from 'fastify';

import { describeError } from '../../../domain/error-detail';

/** The reason stays in the log: the caller only needs to know that nothing was confirmed. */
export function sendUnavailable(
  request: FastifyRequest,
  reply: FastifyReply,
  error: unknown,
): FastifyReply {
  request.log.error({ reason: describeError(error) }, 'The request could not be attended');
  return reply.code(503).send({ error: 'SERVICE_UNAVAILABLE' });
}
