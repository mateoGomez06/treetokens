import { BUYER_EMAIL, TestDatabase } from './helpers/test-database';
import {
  createWorkerHarness,
  OPERATOR_EMAIL,
  TEST_INBOX,
  type WorkerHarness,
} from './helpers/worker-harness';

describe('retries, contingency and reprocessing on PostgreSQL', () => {
  let database: TestDatabase;
  let worker: WorkerHarness;
  let merchantId: string;

  beforeAll(async () => {
    database = await TestDatabase.create('contingency');
  });
  beforeEach(async () => {
    worker = createWorkerHarness(database);
    merchantId = await database.createMerchant();
  });
  afterEach(async () => {
    await expect(database.balanceDiscrepancies()).resolves.toBe(0);
  });
  afterAll(async () => {
    await database.close();
  });

  const reprocess = async (
    orderId: string,
    outcome: Parameters<WorkerHarness['reprocess']['execute']>[0]['outcome'] = null,
  ): Promise<void> => {
    const event = (await database.dlqEvents(orderId)).at(-1);
    await worker.reprocess.execute({
      dlqEventId: event?.id ?? '',
      operatorEmail: OPERATOR_EMAIL,
      outcome,
    });
  };

  it('stores one event after 5 attempts, with everything needed to understand it', async () => {
    worker.climateTrade.purchaseBehavior = 'DOWN';
    const orderId = await database.createOrder(merchantId);

    await worker.sweepAfterEachWait(7);

    expect(worker.climateTrade.requests).toHaveLength(5);
    const events = await database.dlqEvents(orderId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      merchant_id: merchantId,
      order_id: expect.stringMatching(/^ORD-/),
      error_code: 'CLIMATETRADE_HTTP_503',
      error_stack: 'Service Unavailable',
      retry_count: 5,
      is_resolved: false,
      payload_raw: { compensation_id: orderId, step: 'PURCHASE', request: { bonos_quantity: 1 } },
    });
    expect(await database.orderState(orderId)).toMatchObject({
      status: 'FAILED',
      retry_count: 4,
      purchase_requested_at: null,
      kg_co2_offset: null,
      locked_until: null,
      last_error: 'CLIMATETRADE_HTTP_503: Service Unavailable',
    });
    await expect(database.debitCount(merchantId)).resolves.toBe(0);
  });

  it('completes on its own when ClimateTrade comes back', async () => {
    worker.climateTrade.purchaseBehavior = 'DOWN';
    const orderId = await database.createOrder(merchantId);
    await worker.sweepAfterEachWait(3);

    worker.climateTrade.purchaseBehavior = 'OK';
    await worker.sweepAfterEachWait(1);
    expect(await database.orderState(orderId)).toMatchObject({ status: 'COMPLETED', email_status: 'SENT' });
    expect(await database.dlqEvents(orderId)).toHaveLength(0);
  });

  it('continues a failed purchase after reprocessing', async () => {
    worker.climateTrade.purchaseBehavior = 'REJECTED';
    const orderId = await database.createOrder(merchantId);
    await worker.sweep.execute();

    worker.climateTrade.purchaseBehavior = 'OK';
    await reprocess(orderId);
    await worker.sweep.execute();

    expect(await database.orderState(orderId)).toMatchObject({ status: 'COMPLETED', email_status: 'SENT' });
    expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
    await expect(database.debitCount(merchantId)).resolves.toBe(1);
    expect((await database.dlqEvents(orderId))[0]).toMatchObject({
      is_resolved: true,
      resolved_by: expect.any(String),
    });
    await expect(reprocess(orderId)).rejects.toThrow(/ya está resuelto/);
  });

  it('creates a new event when a reprocessed order fails again', async () => {
    worker.climateTrade.purchaseBehavior = 'REJECTED';
    const orderId = await database.createOrder(merchantId);
    await worker.sweep.execute();
    await reprocess(orderId);
    await worker.sweep.execute();

    const events = await database.dlqEvents(orderId);
    expect(events.map((event) => event.is_resolved)).toEqual([true, false]);
  });

  it('repeats only the email after reprocessing a failed email', async () => {
    worker.mailer.behavior = 'REJECTED';
    const orderId = await database.createOrder(merchantId);
    await worker.sweep.execute();
    expect(await database.orderState(orderId)).toMatchObject({ status: 'COMPLETED', email_status: 'FAILED' });

    worker.mailer.behavior = 'OK';
    await reprocess(orderId);
    await worker.sweep.execute();

    expect(await database.orderState(orderId)).toMatchObject({
      status: 'COMPLETED',
      email_status: 'SENT',
      brevo_message_id: `<${orderId}@mock.invalid>`,
    });
    expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
    expect(worker.mailer.sentCount(orderId)).toBe(1);
    await expect(database.debitCount(merchantId)).resolves.toBe(1);
  });

  it('records a late certificate without buying again', async () => {
    worker.climateTrade.purchaseBehavior = 'LATE_CERTIFICATE';
    worker.climateTrade.certificatesReady = false;
    const orderId = await database.createOrder(merchantId);
    await worker.sweep.execute();
    expect(await database.orderState(orderId)).toMatchObject({ status: 'COMPLETED', certificate_url: null });

    worker.climateTrade.certificatesReady = true;
    await worker.sweepAfterEachWait(1);
    const order = await database.orderState(orderId);
    expect(order.email_status).toBe('SENT');
    expect(order.certificate_url).toMatch(/^https:/);
    expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
  });

  describe('uncertain purchase', () => {
    const loseTheResponse = async (): Promise<string> => {
      worker.climateTrade.purchaseBehavior = 'LOST_RESPONSE';
      worker.climateTrade.lookupBehavior = 'UNSUPPORTED';
      const orderId = await database.createOrder(merchantId);
      await worker.sweepAfterEachWait(3);
      worker.climateTrade.purchaseBehavior = 'OK';
      return orderId;
    };

    it('buys once and waits for a person', async () => {
      const orderId = await loseTheResponse();

      expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
      await expect(database.debitCount(merchantId)).resolves.toBe(0);
      const events = await database.dlqEvents(orderId);
      expect(events.map((event) => event.error_code)).toEqual(['PURCHASE_OUTCOME_UNKNOWN']);
      expect((await database.orderState(orderId)).purchase_requested_at).not.toBeNull();
      await expect(reprocess(orderId)).rejects.toThrow(/--outcome/);
    });

    it('registers the existing purchase and its debit without buying again', async () => {
      const orderId = await loseTheResponse();
      await reprocess(orderId, {
        kind: 'PURCHASED',
        purchase: {
          txId: '981',
          txHashes: [],
          certificateUrl: 'https://files.example.com/981.pdf',
          costAmount: 0.0506,
          costCurrency: 'USD',
        },
      });
      await worker.sweep.execute();

      expect(await database.orderState(orderId)).toMatchObject({
        status: 'COMPLETED',
        email_status: 'SENT',
        climatetrade_tx_id: '981',
        kg_co2_offset: '10.0000',
        fx_rate: '3419.640000',
      });
      expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
      await expect(database.balance(merchantId)).resolves.toBe(500);
    });

    it('buys again when the operator confirms it never happened', async () => {
      worker.climateTrade.purchaseBehavior = 'TIMEOUT';
      worker.climateTrade.lookupBehavior = 'UNSUPPORTED';
      const orderId = await database.createOrder(merchantId);
      await worker.sweepAfterEachWait(2);

      worker.climateTrade.purchaseBehavior = 'OK';
      await reprocess(orderId, { kind: 'NOT_PURCHASED' });
      await worker.sweep.execute();

      expect(await database.orderState(orderId)).toMatchObject({ status: 'COMPLETED', email_status: 'SENT' });
      expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
      await expect(database.balance(merchantId)).resolves.toBe(500);
    });

    it('confirms by itself that nothing was bought and then buys', async () => {
      worker.climateTrade.purchaseBehavior = 'TIMEOUT';
      const orderId = await database.createOrder(merchantId);
      await worker.sweep.execute();
      expect((await database.orderState(orderId)).purchase_requested_at).not.toBeNull();

      worker.climateTrade.purchaseBehavior = 'OK';
      await worker.sweepAfterEachWait(1);
      expect(await database.orderState(orderId)).toMatchObject({ status: 'COMPLETED' });
      expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
    });

    it('waits 5 minutes after a process died while buying', async () => {
      const orderId = await database.createOrder(merchantId);
      const { repository } = worker;
      const dead = await repository.claimById(orderId);
      if (dead === null) {
        throw new Error('The order should be available');
      }
      await repository.beginAttempt(dead);
      await repository.markPurchaseRequested(dead, 10, 3400);

      await database.advanceClock(3.5);
      await expect(worker.sweep.execute()).resolves.toMatchObject({ claimed: 1, rescheduled: 1 });
      expect(await database.orderState(orderId)).toMatchObject({ step_attempts: 1, locked_until: null });
      expect(worker.climateTrade.requests).toHaveLength(0);

      await database.advanceClock(2);
      await expect(worker.sweep.execute()).resolves.toMatchObject({ claimed: 1, completed: 1 });
      expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
    });
  });

  it('does not reopen an order whose state changed, and leaves its event pending', async () => {
    worker.climateTrade.purchaseBehavior = 'REJECTED';
    const orderId = await database.createOrder(merchantId);
    await worker.sweep.execute();
    const [event] = await database.dlqEvents(orderId);
    const operatorId = (await worker.dlqEvents.findAuthorizedOperatorId(OPERATOR_EMAIL)) ?? '';
    const reopen = { dlqEventId: event?.id ?? '', operatorId, compensationId: orderId };

    await database.pool.query("UPDATE compensations SET status = 'PENDING' WHERE id = $1", [orderId]);
    await expect(worker.dlqEvents.reopen({ ...reopen, outcome: null })).rejects.toThrow(
      /not in contingency/,
    );
    await expect(
      worker.dlqEvents.reopen({
        ...reopen,
        outcome: {
          kind: 'PURCHASED',
          purchase: { txId: '1', txHashes: [], certificateUrl: null, costAmount: 1, costCurrency: 'USD' },
        },
      }),
    ).rejects.toThrow(/not in contingency/);
    expect((await database.dlqEvents(orderId))[0]?.is_resolved).toBe(false);

    await database.pool.query("UPDATE compensations SET status = 'FAILED' WHERE id = $1", [orderId]);
    await expect(worker.dlqEvents.reopen({ ...reopen, outcome: null })).resolves.toBe(true);
    await expect(worker.dlqEvents.reopen({ ...reopen, outcome: null })).resolves.toBe(false);
  });

  it('only accepts active STA operators', async () => {
    await database.pool.query(
      `INSERT INTO users (email, password_hash, role, is_active) VALUES
         ('viewer@example.com', 'x', 'MERCHANT_VIEWER', true),
         ('retired@example.com', 'x', 'STA_OPERATOR', false)`,
    );
    const find = (email: string): Promise<string | null> => worker.dlqEvents.findAuthorizedOperatorId(email);
    await expect(find('viewer@example.com')).resolves.toBeNull();
    await expect(find('retired@example.com')).resolves.toBeNull();
    await expect(find(OPERATOR_EMAIL.toUpperCase())).resolves.not.toBeNull();
  });

  it("never gives the buyer's email to a third party", async () => {
    await database.createOrder(merchantId);
    await worker.sweep.execute();

    const handedOver = JSON.stringify([worker.climateTrade.requests, worker.mailer.sent]);
    expect(handedOver).toContain(TEST_INBOX);
    expect(handedOver).not.toContain(BUYER_EMAIL);
  });
});
