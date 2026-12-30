import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

import { registerAdminRoutes } from '../../src/infrastructure/http/routes/admin.route';
import { buildServer } from '../../src/infrastructure/http/server';
import { checkDatabaseHealth } from '../../src/infrastructure/postgres/pool';
import { TestDatabase } from './helpers/test-database';
import { createWorkerHarness, OPERATOR_EMAIL, type WorkerHarness } from './helpers/worker-harness';

const PURCHASED = {
  kind: 'PURCHASED',
  txId: 'CT-981',
  costAmount: 0.0506,
  costCurrency: 'USD',
  certificateUrl: 'https://files.example.com/981.pdf',
} as const;

describe('POST /admin/dlq-events/:id/reprocess', () => {
  let database: TestDatabase;
  let worker: WorkerHarness;
  let app: FastifyInstance;
  let merchantId: string;

  beforeAll(async () => {
    database = await TestDatabase.create('admin');
  });
  beforeEach(async () => {
    worker = createWorkerHarness(database);
    merchantId = await database.createMerchant();
    app = buildServer({ logLevel: 'silent', checkDatabase: () => checkDatabaseHealth(database.pool) });
    registerAdminRoutes(app, { reprocessDlqEvent: worker.reprocess });
  });
  afterEach(async () => {
    await app.close();
    await expect(database.balanceDiscrepancies()).resolves.toBe(0);
  });
  afterAll(async () => {
    await database.close();
  });

  const reprocess = (eventId: string, outcome: unknown = null, operatorEmail = OPERATOR_EMAIL) =>
    app.inject({
      method: 'POST',
      url: `/admin/dlq-events/${eventId}/reprocess`,
      payload: { operatorEmail, outcome },
    });

  async function lastEventId(orderId: string): Promise<string> {
    return (await database.dlqEvents(orderId)).at(-1)?.id ?? '';
  }

  async function rejectedPurchase(): Promise<{ orderId: string; eventId: string }> {
    worker.climateTrade.purchaseBehavior = 'REJECTED';
    const orderId = await database.createOrder(merchantId);
    await worker.sweep.execute();
    worker.climateTrade.purchaseBehavior = 'OK';
    return { orderId, eventId: await lastEventId(orderId) };
  }

  async function uncertainPurchase(): Promise<{ orderId: string; eventId: string }> {
    worker.climateTrade.purchaseBehavior = 'LOST_RESPONSE';
    worker.climateTrade.lookupBehavior = 'UNSUPPORTED';
    const orderId = await database.createOrder(merchantId);
    await worker.sweepAfterEachWait(3);
    worker.climateTrade.purchaseBehavior = 'OK';
    return { orderId, eventId: await lastEventId(orderId) };
  }

  it('returns the order to the worker and registers who did it', async () => {
    const { orderId, eventId } = await rejectedPurchase();

    const response = await reprocess(eventId);
    await worker.sweep.execute();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ compensationId: orderId });
    expect((await database.orderState(orderId)).status).toBe('COMPLETED');
    await expect(database.debitCount(merchantId)).resolves.toBe(1);
    await expect(database.auditOf(eventId)).resolves.toEqual([
      {
        email: OPERATOR_EMAIL,
        action: 'dlq.reprocessed',
        entity_type: 'dlq_event',
        changes: { compensation_id: orderId, outcome: null },
      },
    ]);
  });

  it('two people at once: one reprocesses and the other is told', async () => {
    const { orderId, eventId } = await rejectedPurchase();

    const responses = await Promise.all([reprocess(eventId), reprocess(eventId)]);
    await worker.sweep.execute();

    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    expect(responses.find(({ statusCode }) => statusCode === 409)?.json()).toEqual({
      error: 'ALREADY_RESOLVED',
    });
    expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
    await expect(database.debitCount(merchantId)).resolves.toBe(1);
    await expect(database.auditOf(eventId)).resolves.toHaveLength(1);
  });

  it('asks about an uncertain purchase, and records it without buying again', async () => {
    const { orderId, eventId } = await uncertainPurchase();

    const withoutAnswer = await reprocess(eventId);
    expect(withoutAnswer.statusCode).toBe(409);
    expect(withoutAnswer.json()).toEqual({ error: 'OUTCOME_REQUIRED' });
    await expect(database.auditOf(eventId)).resolves.toHaveLength(0);

    expect((await reprocess(eventId, PURCHASED)).statusCode).toBe(200);
    expect(await database.orderState(orderId)).toMatchObject({
      status: 'COMPLETED',
      climatetrade_tx_id: 'CT-981',
      certificate_url: PURCHASED.certificateUrl,
    });
    expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
    await expect(database.balance(merchantId)).resolves.toBe(500);
    expect((await database.auditOf(eventId))[0]?.changes).toEqual({
      compensation_id: orderId,
      outcome: 'PURCHASED',
      climatetrade_tx_id: 'CT-981',
      cost_amount: 0.0506,
      cost_currency: 'USD',
    });
  });

  it('refuses a purchase that already belongs to another order', async () => {
    const { orderId, eventId } = await uncertainPurchase();
    await database.pool.query(
      `UPDATE compensations SET climatetrade_tx_id = 'CT-USADA'
       WHERE id = (SELECT id FROM compensations WHERE id <> $1 LIMIT 1)`,
      [orderId],
    );

    const response = await reprocess(eventId, { ...PURCHASED, txId: 'CT-USADA' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: 'PURCHASE_ALREADY_USED' });
    await expect(database.debitCount(merchantId)).resolves.toBe(0);
  });

  it('buys again when the operator confirms that nothing was bought', async () => {
    const { orderId, eventId } = await uncertainPurchase();

    expect((await reprocess(eventId, { kind: 'NOT_PURCHASED' })).statusCode).toBe(200);
    await worker.sweep.execute();

    expect((await database.orderState(orderId)).status).toBe('COMPLETED');
    await expect(database.debitCount(merchantId)).resolves.toBe(1);
  });

  it('explains why it cannot reprocess', async () => {
    const { eventId } = await rejectedPurchase();
    await worker.dlqEvents.recordInvalidNotice({ messageId: 'm-1', rawBody: '{', reason: 'x' });
    const unreadable = (await database.invalidNotices())[0]?.id ?? '';

    const answers = [
      await reprocess(eventId, null, 'nadie@example.com'),
      await reprocess(randomUUID()),
      await reprocess(unreadable),
      await reprocess(eventId, { kind: 'NOT_PURCHASED' }),
    ];

    expect(answers.map((answer) => [answer.statusCode, answer.json().error])).toEqual([
      [403, 'OPERATOR_NOT_AUTHORIZED'],
      [404, 'EVENT_NOT_FOUND'],
      [409, 'EVENT_WITHOUT_ORDER'],
      [409, 'OUTCOME_NOT_EXPECTED'],
    ]);
  });

  it.each([
    ['an id that is not one', 'no-es-un-id', { operatorEmail: OPERATOR_EMAIL, outcome: null }],
    ['no body', randomUUID(), undefined],
    ['no outcome', randomUUID(), { operatorEmail: OPERATOR_EMAIL }],
    ['an unknown field', randomUUID(), { operatorEmail: OPERATOR_EMAIL, outcome: null, extra: 1 }],
    [
      'a purchase without cost',
      randomUUID(),
      { operatorEmail: OPERATOR_EMAIL, outcome: { kind: 'PURCHASED', txId: '1' } },
    ],
    [
      'a certificate link that could run code',
      randomUUID(),
      {
        operatorEmail: OPERATOR_EMAIL,
        outcome: { ...PURCHASED, certificateUrl: 'javascript:alert(1)' },
      },
    ],
  ])('answers 400 to %s', async (_case, id, payload) => {
    const response = await app.inject({
      method: 'POST',
      url: `/admin/dlq-events/${id}/reprocess`,
      ...(payload !== undefined && { payload }),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'INVALID_REQUEST' });
  });

  it('answers 503 without database and does not reveal why', async () => {
    jest
      .spyOn(worker.dlqEvents, 'findAuthorizedOperatorId')
      .mockRejectedValue(new Error('connect ECONNREFUSED'));

    const response = await reprocess(randomUUID());

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: 'SERVICE_UNAVAILABLE' });
  });
});
