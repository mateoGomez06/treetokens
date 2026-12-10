import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  ConflictError,
  ForbiddenError,
  InfrastructureError,
  NoActiveProjectError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../../src/domain/errors/domain-error';
import { registerGlobalErrorHandler } from '../../../src/infrastructure/http/error-handler';

function createMockReplyAndRequest(): {
  request: FastifyRequest;
  reply: FastifyReply;
  codeMock: jest.Mock;
  sendMock: jest.Mock;
  logErrorMock: jest.Mock;
} {
  const sendMock = jest.fn();
  const codeMock = jest.fn().mockReturnValue({ send: sendMock });
  const logErrorMock = jest.fn();

  const request = {
    id: 'req-test-1',
    log: {
      error: logErrorMock,
    },
  } as unknown as FastifyRequest;

  const reply = {
    code: codeMock,
    send: sendMock,
  } as unknown as FastifyReply;

  return { request, reply, codeMock, sendMock, logErrorMock };
}

describe('registerGlobalErrorHandler', () => {
  it('maps DomainError instances (4xx and 5xx) cleanly', () => {
    const errors = [
      new ValidationError('bad input'),
      new UnauthorizedError('no auth'),
      new ForbiddenError('suspended'),
      new NotFoundError('missing'),
      new ConflictError('conflict'),
      new NoActiveProjectError(),
      new InfrastructureError('downstream failed'),
    ];

    for (const err of errors) {
      const { request, reply, codeMock, sendMock, logErrorMock } = createMockReplyAndRequest();
      registerGlobalErrorHandler(err, request, reply);

      expect(codeMock).toHaveBeenCalledWith(err.statusCode);
      expect(sendMock).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({ code: err.code }),
          request_id: 'req-test-1',
        }),
      );
      if (err.statusCode >= 500) {
        expect(logErrorMock).toHaveBeenCalledTimes(1);
      } else {
        expect(logErrorMock).not.toHaveBeenCalled();
      }
    }
  });

  it('maps raw ZodError (including root-level path fallback) to 400 VALIDATION_ERROR', () => {
    const parsed = z.object({ a: z.number() }).safeParse({ a: 'nope' });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const { request, reply, codeMock, sendMock } = createMockReplyAndRequest();
      registerGlobalErrorHandler(parsed.error, request, reply);

      expect(codeMock).toHaveBeenCalledWith(400);
      expect(sendMock).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({ code: 'VALIDATION_ERROR' }),
        }),
      );
    }

    const rootParsed = z.string().safeParse(123);
    expect(rootParsed.success).toBe(false);
    if (!rootParsed.success) {
      const { request, reply, sendMock } = createMockReplyAndRequest();
      registerGlobalErrorHandler(rootParsed.error, request, reply);
      expect(sendMock).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({
            details: [expect.objectContaining({ field: 'body' })],
          }),
        }),
      );
    }
  });

  it('maps Fastify 4xx errors (with and without code) and unknown 500 errors without leaking internals', () => {
    const { request, reply, codeMock, sendMock } = createMockReplyAndRequest();
    const fastifyErr = Object.assign(new Error('Payload too large'), {
      statusCode: 413,
      code: 'FST_ERR_CTP_BODY_TOO_LARGE',
    }) as FastifyError;

    registerGlobalErrorHandler(fastifyErr, request, reply);
    expect(codeMock).toHaveBeenCalledWith(413);
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: 'FST_ERR_CTP_BODY_TOO_LARGE' }),
      }),
    );

    const noCodeReq = createMockReplyAndRequest();
    const fastifyNoCodeErr = Object.assign(new Error('Generic 400'), {
      statusCode: 400,
    }) as FastifyError;
    registerGlobalErrorHandler(fastifyNoCodeErr, noCodeReq.request, noCodeReq.reply);
    expect(noCodeReq.sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: 'BAD_REQUEST' }),
      }),
    );

    const internal = createMockReplyAndRequest();
    registerGlobalErrorHandler(new Error('sensitive db stack'), internal.request, internal.reply);
    expect(internal.codeMock).toHaveBeenCalledWith(500);
    expect(internal.logErrorMock).toHaveBeenCalledTimes(1);
    expect(internal.sendMock).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred.',
        details: [],
      },
      request_id: 'req-test-1',
    });
  });
});
