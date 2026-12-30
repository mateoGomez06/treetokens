import { randomUUID } from 'node:crypto';

import type {
  DlqEventRepository,
  ReopenInput,
  UncertainPurchaseOutcome,
} from '../../../src/application/ports/dlq-event.repository';
import { ReprocessDlqEventUseCase } from '../../../src/application/use-cases/reprocess-dlq-event.use-case';
import type { Compensation } from '../../../src/domain/entities/compensation';
import { buildOrder } from '../helpers/worker-fixture';

const OPERATOR = 'operador@example.com';
const USED_TX_ID = '555';

const purchased = {
  kind: 'PURCHASED',
  purchase: { txId: '981', txHashes: [], certificateUrl: null, costAmount: 0.05, costCurrency: 'USD' },
} as const;

function createFixture(order: Compensation | null, isResolved = false) {
  const eventId = randomUUID();
  const reopened: ReopenInput[] = [];
  const dlqEvents: DlqEventRepository = {
    recordInvalidNotice: async () => {},
    findAuthorizedOperatorId: async (email) => (email === OPERATOR ? 'operator-id' : null),
    findEvent: async (id) =>
      id === eventId
        ? { id, errorCode: 'CLIMATETRADE_HTTP_503', isResolved, compensationId: order?.id ?? null }
        : null,
    findCompensation: async () => order,
    isPurchaseRecorded: async (txId) => txId === USED_TX_ID,
    reopen: async (input) => {
      reopened.push(input);
      return true;
    },
  };
  return { dlqEvents, eventId, reopened, useCase: new ReprocessDlqEventUseCase(dlqEvents) };
}

interface RefusedCase {
  readonly order: Compensation | null;
  readonly outcome: UncertainPurchaseOutcome | null;
  readonly isResolved?: boolean;
}

const uncertain = buildOrder({ status: 'FAILED', purchaseRequestedAt: new Date() });

describe('ReprocessDlqEventUseCase', () => {
  it.each([
    ['a failed purchase', buildOrder({ status: 'FAILED' }), null],
    [
      'a failed email',
      buildOrder({ status: 'COMPLETED', climatetradeTxId: 'tx', emailStatus: 'FAILED' }),
      null,
    ],
    ['an uncertain purchase that never happened', uncertain, { kind: 'NOT_PURCHASED' } as const],
    ['an uncertain purchase that did happen', uncertain, purchased],
  ])('returns %s to the worker', async (_name, order, outcome) => {
    const { useCase, eventId, reopened } = createFixture(order);
    await expect(
      useCase.execute({ dlqEventId: eventId, operatorEmail: OPERATOR, outcome }),
    ).resolves.toEqual({ compensationId: order.id, externalOrderId: 'ORD-1042' });
    expect(reopened).toEqual([
      { dlqEventId: eventId, operatorId: 'operator-id', compensationId: order.id, outcome },
    ]);
  });

  it.each([
    [
      'an uncertain purchase without --outcome',
      { order: uncertain, outcome: null },
      { code: 'OUTCOME_REQUIRED', message: expect.stringMatching(/No se sabe si esta orden se compró/) },
    ],
    [
      '--outcome on a normal failure',
      { order: buildOrder({ status: 'FAILED' }), outcome: purchased },
      { code: 'OUTCOME_NOT_EXPECTED', message: expect.stringMatching(/sin --outcome/) },
    ],
    [
      'a purchase that belongs to another order',
      {
        order: uncertain,
        outcome: { ...purchased, purchase: { ...purchased.purchase, txId: USED_TX_ID } },
      },
      { code: 'PURCHASE_ALREADY_USED', message: expect.stringMatching(/pertenece a otra orden/) },
    ],
    [
      'an order that already moved on',
      { order: buildOrder(), outcome: null },
      { code: 'NOT_IN_CONTINGENCY', message: expect.stringMatching(/ya no está en contingencia/) },
    ],
    [
      'a resolved event',
      { order: buildOrder({ status: 'FAILED' }), outcome: null, isResolved: true },
      { code: 'ALREADY_RESOLVED', message: expect.stringMatching(/ya está resuelto/) },
    ],
    [
      'an event without order',
      { order: null, outcome: null },
      { code: 'EVENT_WITHOUT_ORDER', message: expect.stringMatching(/no corresponde a ninguna orden/) },
    ],
  ])('refuses %s', async (_name, { order, outcome, isResolved }: RefusedCase, rejection) => {
    const { useCase, eventId, reopened } = createFixture(order, isResolved);
    await expect(
      useCase.execute({ dlqEventId: eventId, operatorEmail: OPERATOR, outcome }),
    ).rejects.toMatchObject(rejection);
    expect(reopened).toHaveLength(0);
  });

  it('refuses unknown operators and events', async () => {
    const { useCase, eventId } = createFixture(buildOrder({ status: 'FAILED' }));
    await expect(
      useCase.execute({ dlqEventId: eventId, operatorEmail: 'otro@example.com', outcome: null }),
    ).rejects.toMatchObject({
      code: 'OPERATOR_NOT_AUTHORIZED',
      message: expect.stringMatching(/El operador no existe/),
    });
    await expect(
      useCase.execute({ dlqEventId: randomUUID(), operatorEmail: OPERATOR, outcome: null }),
    ).rejects.toMatchObject({
      code: 'EVENT_NOT_FOUND',
      message: expect.stringMatching(/evento de contingencia no existe/),
    });
  });

  it('reports that someone else resolved the event first', async () => {
    const { useCase, eventId, dlqEvents } = createFixture(buildOrder({ status: 'FAILED' }));
    jest.spyOn(dlqEvents, 'reopen').mockResolvedValueOnce(false);
    await expect(
      useCase.execute({ dlqEventId: eventId, operatorEmail: OPERATOR, outcome: null }),
    ).rejects.toMatchObject({
      code: 'ALREADY_RESOLVED',
      message: expect.stringMatching(/Otra persona resolvió/),
    });
  });
});
