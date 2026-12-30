import type {
  FailureDetail,
  FailureRepository,
  FailureResolution,
  PendingFailures,
} from '@/server/application/ports/failure.repository';
import type {
  ReprocessRequest,
  ReprocessResult,
  WorkerClient,
} from '@/server/application/ports/worker-client';
import { ReprocessFailuresUseCase } from '@/server/application/use-cases/reprocess-failures.use-case';

const OPERATOR = 'operador@example.com';
const REQUEST = { failureId: 'f-1', operatorEmail: OPERATOR, answer: null } as const;

const REPROCESSED: ReprocessResult = { kind: 'REPROCESSED' };
const NO_ANSWER: ReprocessResult = { kind: 'NO_ANSWER' };
const ALREADY_RESOLVED: ReprocessResult = { kind: 'REJECTED', reason: 'ALREADY_RESOLVED' };
const NOT_IN_CONTINGENCY: ReprocessResult = { kind: 'REJECTED', reason: 'NOT_IN_CONTINGENCY' };

function detailWith(resolution: FailureResolution | null): FailureDetail {
  return {
    id: 'f-1',
    cause: { code: 'CLIMATETRADE_HTTP_503', text: '' },
    stepName: '',
    attempts: 5,
    createdAt: new Date(),
    order: null,
    purchase: null,
    originalData: {},
    action: resolution === null ? 'RETRY' : null,
    resolution,
  };
}

function createFixture(
  answers: readonly ReprocessResult[],
  pending: PendingFailures = { total: 0, retryable: 0, uncertain: 0 },
  resolution: FailureResolution | null = null,
) {
  const requests: ReprocessRequest[] = [];
  const worker: WorkerClient = {
    reprocess: async (request) => {
      requests.push(request);
      return answers[requests.length - 1] ?? NO_ANSWER;
    },
  };
  const failures: FailureRepository = {
    countPending: async () => pending,
    list: async () => ({ failures: [], next: null }),
    findById: async () => detailWith(resolution),
    listRetryableIds: async () => answers.map((_answer, index) => `f-${index}`),
    close: async () => true,
  };
  return { requests, useCase: new ReprocessFailuresUseCase(failures, worker) };
}

describe('reprocess one failure', () => {
  it.each([[REPROCESSED], [ALREADY_RESOLVED], [NOT_IN_CONTINGENCY]])(
    'trusts the worker when it answers %j',
    async (answer) => {
      const { useCase, requests } = createFixture([answer]);

      expect(await useCase.one(REQUEST)).toEqual(answer);
      expect(requests).toEqual([REQUEST]);
    },
  );

  const resolvedBy = (email: string | null, kind: FailureResolution['kind'] = 'REPROCESSED') => ({
    kind,
    note: kind === 'CLOSED' ? 'No se va a reintentar' : null,
    resolvedBy: email,
    resolvedAt: new Date(),
  });

  it.each([
    ['nothing changed', null, NO_ANSWER],
    ['the worker did it for this person', resolvedBy('Operador@example.com'), REPROCESSED],
    ['someone else did it', resolvedBy('otra@example.com'), ALREADY_RESOLVED],
    ['this person had closed it', resolvedBy(OPERATOR, 'CLOSED'), ALREADY_RESOLVED],
  ])('without an answer, reads the failure again: %s', async (_case, resolution, expected) => {
    const { useCase } = createFixture([NO_ANSWER], undefined, resolution);

    expect(await useCase.one(REQUEST)).toEqual(expected);
  });
});

describe('reprocess all the pending ones', () => {
  it('counts what returned, what failed and what needs a person', async () => {
    const { useCase, requests } = createFixture(
      [REPROCESSED, NOT_IN_CONTINGENCY, ALREADY_RESOLVED, REPROCESSED],
      { total: 4, retryable: 1, uncertain: 3 },
    );

    expect(await useCase.allPending(OPERATOR)).toEqual({
      returned: 2,
      failed: 1,
      uncertain: 3,
      remaining: 0,
    });
    expect(requests.every(({ answer }) => answer === null)).toBe(true);
  });

  it('stops when the worker does not answer, instead of waiting for each one', async () => {
    const { useCase, requests } = createFixture([REPROCESSED, NO_ANSWER, REPROCESSED], {
      total: 2,
      retryable: 2,
      uncertain: 0,
    });

    expect(await useCase.allPending(OPERATOR)).toMatchObject({
      returned: 1,
      failed: 1,
      remaining: 1,
    });
    expect(requests).toHaveLength(2);
  });
});
