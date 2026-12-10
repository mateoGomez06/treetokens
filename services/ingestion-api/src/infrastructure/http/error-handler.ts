import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

import { DomainError, type ErrorDetail } from '../../domain/errors/domain-error';

interface ErrorEnvelope {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details: readonly ErrorDetail[];
  };
  readonly request_id: string;
}

function mapZodIssues(error: ZodError): readonly ErrorDetail[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : 'body',
    message: issue.message,
  }));
}

export function registerGlobalErrorHandler(
  error: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  if (error instanceof DomainError) {
    const payload: ErrorEnvelope = {
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
      request_id: request.id,
    };

    if (error.statusCode >= 500) {
      request.log.error(
        { err: error, code: error.code, statusCode: error.statusCode },
        'Domain infrastructure error',
      );
    }

    void reply.code(error.statusCode).send(payload);
    return;
  }

  if (error instanceof ZodError) {
    const payload: ErrorEnvelope = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request payload failed strict schema validation.',
        details: mapZodIssues(error),
      },
      request_id: request.id,
    };

    void reply.code(400).send(payload);
    return;
  }

  const fastifyErr = error as FastifyError;
  if (typeof fastifyErr.statusCode === 'number' && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
    const payload: ErrorEnvelope = {
      error: {
        code: fastifyErr.code ?? 'BAD_REQUEST',
        message: fastifyErr.message,
        details: [],
      },
      request_id: request.id,
    };

    void reply.code(fastifyErr.statusCode).send(payload);
    return;
  }

  request.log.error({ err: error }, 'Unhandled internal server error');

  const payload: ErrorEnvelope = {
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred.',
      details: [],
    },
    request_id: request.id,
  };

  void reply.code(500).send(payload);
}
