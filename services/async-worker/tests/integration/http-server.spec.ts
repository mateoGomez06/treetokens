import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

import { registerWorkerRoutes } from '../../src/infrastructure/http/routes/worker.route';
import { buildServer } from '../../src/infrastructure/http/server';
import { checkDatabaseHealth, createPostgresPool } from '../../src/infrastructure/postgres/pool';
import { TestDatabase } from './helpers/test-database';
import { createWorkerHarness, type WorkerHarness } from './helpers/worker-harness';

describe('worker HTTP routes', () => {
  let database: TestDatabase;
  let worker: WorkerHarness;
  let app: FastifyInstance;

  beforeAll(async () => {
    database = await TestDatabase.create('http');
  });
  beforeEach(async () => {
    await database.pool.query('DELETE FROM dlq_events');
    worker = createWorkerHarness(database);
    app = buildServer({ logLevel: 'silent', checkDatabase: () => checkDatabaseHealth(database.pool) });
    registerWorkerRoutes(app, {
      handleNotice: worker.handleNotice,
      handleDeadLetter: worker.handleDeadLetter,
      sweepDueCompensations: worker.sweep,
    });
  });
  afterEach(async () => {
    await app.close();
  });
  afterAll(async () => {
    await database.close();
  });

  const envelope = (compensationId: string, messageId = randomUUID()) => ({
    message: {
      data: Buffer.from(
        JSON.stringify({
          compensation_id: compensationId,
          merchant_id: randomUUID(),
          is_test: false,
          external_order_id: 'ORD-1042',
        }),
      ).toString('base64'),
      messageId,
    },
    subscription: 'projects/p/subscriptions/s',
  });

  const post = (url: string, payload?: object | string) =>
    app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/json' },
      payload: payload ?? '',
    });

  it('reports the database in GET /health', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', database: 'connected' });
  });

  it('answers 503 in GET /health without database', async () => {
    const pool = createPostgresPool({
      connectionString: 'postgresql://postgres:postgres@127.0.0.1:1/none',
      max: 1,
      idleTimeoutMillis: 1000,
      connectionTimeoutMillis: 500,
    });
    const offline = buildServer({ logLevel: 'silent', checkDatabase: () => checkDatabaseHealth(pool) });
    const response = await offline.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ database: 'disconnected' });
    await offline.close();
    await pool.end();
  });

  it('processes the order of a notice and answers 204, also when repeated', async () => {
    const orderId = await database.createOrder(await database.createMerchant());
    const first = await post('/pubsub/compensation-requested', envelope(orderId));
    const second = await post('/pubsub/compensation-requested', envelope(orderId));

    expect([first.statusCode, second.statusCode]).toEqual([204, 204]);
    expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
  });

  it('answers 204 to a temporary failure: the retry is in the database', async () => {
    worker.climateTrade.purchaseBehavior = 'DOWN';
    const orderId = await database.createOrder(await database.createMerchant());
    const response = await post('/pubsub/compensation-requested', envelope(orderId));

    expect(response.statusCode).toBe(204);
    expect((await database.orderState(orderId)).next_attempt_at).not.toBeNull();
  });

  it.each(['/pubsub/compensation-requested', '/pubsub/dead-letter'])(
    'stores unreadable notices and unknown orders once: %s',
    async (url) => {
      const unknownOrder = envelope(randomUUID());
      const responses = [
        await post(url, unknownOrder),
        await post(url, unknownOrder),
        await post(url, '{not json \u0000'),
        await post(url),
      ];

      expect(responses.map((response) => response.statusCode)).toEqual([204, 204, 204, 204]);
      const events = await database.invalidNotices();
      expect(events.map((event) => event.error_stack)).toEqual([
        'The compensation does not exist',
        expect.any(String),
        expect.any(String),
      ]);
    },
  );

  it('creates no event for a dead letter whose order exists', async () => {
    const orderId = await database.createOrder(await database.createMerchant());
    const response = await post('/pubsub/dead-letter', envelope(orderId));

    expect(response.statusCode).toBe(204);
    await expect(database.invalidNotices()).resolves.toHaveLength(0);
    await worker.sweep.execute();
    expect((await database.orderState(orderId)).status).toBe('COMPLETED');
  });

  it('returns the summary of the sweep', async () => {
    await database.createOrder(await database.createMerchant());
    const response = await post('/tasks/sweep');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ claimed: 1, completed: 1, rescheduled: 0, failed: 0 });
  });

  it.each(['/pubsub/compensation-requested', '/pubsub/dead-letter', '/tasks/sweep'])(
    'answers 503 without database so the caller tries again: %s',
    async (url) => {
      const offline = new Error('connect ECONNREFUSED');
      jest.spyOn(worker.repository, 'claimById').mockRejectedValue(offline);
      jest.spyOn(worker.repository, 'claimDue').mockRejectedValue(offline);
      jest.spyOn(worker.repository, 'exists').mockRejectedValue(offline);

      const response = await post(url, envelope(randomUUID()));
      expect(response.statusCode).toBe(503);
      expect(response.body).not.toContain('ECONNREFUSED');
    },
  );
});
