import { randomUUID } from 'node:crypto';

import { TestDatabase } from './helpers/test-database';
import { createWorkerHarness, type WorkerHarness } from './helpers/worker-harness';

describe('purchase and debit on PostgreSQL', () => {
  let database: TestDatabase;
  let worker: WorkerHarness;

  beforeAll(async () => {
    database = await TestDatabase.create('purchase');
  });
  beforeEach(() => {
    worker = createWorkerHarness(database);
  });
  afterEach(async () => {
    await expect(database.balanceDiscrepancies()).resolves.toBe(0);
  });
  afterAll(async () => {
    await database.close();
  });

  it('turns an order of 2 bonos into 20 kg and a debit of 1.000 COP', async () => {
    const merchantId = await database.createMerchant(500);
    const orderId = await database.createOrder(merchantId, { bonosQuantity: 2 });

    await expect(worker.processCompensation.execute(orderId)).resolves.toBe('COMPLETED');

    const order = await database.orderState(orderId);
    expect(order).toMatchObject({
      status: 'COMPLETED',
      email_status: 'SENT',
      kg_co2_offset: '20.0000',
      fx_rate: '3419.640000',
      step_attempts: 0,
      locked_until: null,
      last_error: null,
    });
    expect(order.certificate_url).toMatch(/^https:/);
    await expect(database.balance(merchantId)).resolves.toBe(1000);
  });

  it('buys, debits and emails once per order: 100 orders, 3 simultaneous notices each', async () => {
    const merchantId = await database.createMerchant(500);
    const orderIds = await Promise.all(
      Array.from({ length: 100 }, () => database.createOrder(merchantId)),
    );

    const notices = [...orderIds, ...orderIds, ...orderIds];
    const outcomes = await Promise.all(notices.map((id) => worker.processCompensation.execute(id)));

    expect(outcomes.filter((outcome) => outcome === 'COMPLETED')).toHaveLength(100);
    expect(outcomes.filter((outcome) => outcome === 'SKIPPED')).toHaveLength(200);
    expect(orderIds.map((id) => worker.climateTrade.purchaseCount(id))).toEqual(
      orderIds.map(() => 1),
    );
    expect(orderIds.map((id) => worker.mailer.sentCount(id))).toEqual(orderIds.map(() => 1));
    await expect(database.debitCount(merchantId)).resolves.toBe(100);
    await expect(database.balance(merchantId)).resolves.toBe(50_000);
  });

  it('never gives the same order to two simultaneous sweeps', async () => {
    const merchantId = await database.createMerchant();
    const orderIds = await Promise.all(
      Array.from({ length: 30 }, () => database.createOrder(merchantId)),
    );

    const summaries = await Promise.all([worker.sweep.execute(), worker.sweep.execute()]);
    await worker.sweep.execute();

    expect(summaries.reduce((total, summary) => total + summary.claimed, 0)).toBeLessThanOrEqual(30);
    expect(orderIds.map((id) => worker.climateTrade.purchaseCount(id))).toEqual(
      orderIds.map(() => 1),
    );
    await expect(database.debitCount(merchantId)).resolves.toBe(30);
  });

  it('sweeps an order without notice, but not before 60 seconds', async () => {
    const merchantId = await database.createMerchant();
    const orderId = await database.createOrder(merchantId, { ageMinutes: 0 });

    await expect(worker.sweep.execute()).resolves.toMatchObject({ claimed: 0 });
    await database.advanceClock(2);
    await expect(worker.sweep.execute()).resolves.toMatchObject({ claimed: 1, completed: 1 });
    expect((await database.orderState(orderId)).status).toBe('COMPLETED');
  });

  it('completes a sta_test_ order without purchase, debit or email', async () => {
    const merchantId = await database.createMerchant();
    const orderId = await database.createOrder(merchantId, { isTest: true });

    await expect(worker.processCompensation.execute(orderId)).resolves.toBe('COMPLETED');
    await expect(worker.sweep.execute()).resolves.toMatchObject({ claimed: 0 });

    expect(await database.orderState(orderId)).toMatchObject({
      status: 'COMPLETED',
      kg_co2_offset: '10.0000',
      climatetrade_tx_id: null,
      locked_until: null,
    });
    expect(worker.climateTrade.requests).toHaveLength(0);
    expect(worker.mailer.sent).toHaveLength(0);
    await expect(database.debitCount(merchantId)).resolves.toBe(0);
  });

  it('buys without a debit when the rate is 0 COP', async () => {
    const merchantId = await database.createMerchant(0);
    const orderId = await database.createOrder(merchantId);

    await expect(worker.processCompensation.execute(orderId)).resolves.toBe('COMPLETED');
    expect(worker.climateTrade.purchaseCount(orderId)).toBe(1);
    await expect(database.debitCount(merchantId)).resolves.toBe(0);
  });

  it('processes the order of a merchant suspended afterwards', async () => {
    const merchantId = await database.createMerchant();
    const orderId = await database.createOrder(merchantId);
    await database.pool.query("UPDATE merchants SET status = 'SUSPENDED' WHERE id = $1", [merchantId]);

    await expect(worker.processCompensation.execute(orderId)).resolves.toBe('COMPLETED');
  });

  it('undoes the purchase record when the order already has a debit', async () => {
    const merchantId = await database.createMerchant();
    const orderId = await database.createOrder(merchantId);
    await database.pool.query(
      `INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id)
       VALUES ($1, 'DEBIT_OFFSET', 500, $2)`,
      [merchantId, orderId],
    );

    await expect(worker.processCompensation.execute(orderId)).rejects.toThrow(
      /uq_ledger_debit_per_order/,
    );
    const order = await database.orderState(orderId);
    expect(order).toMatchObject({ status: 'PROCESSING', climatetrade_tx_id: null });
    expect(order.purchase_requested_at).not.toBeNull();
    await expect(database.balance(merchantId)).resolves.toBe(500);
  });

  it('ignores a process whose reservation expired', async () => {
    const merchantId = await database.createMerchant();
    const orderId = await database.createOrder(merchantId);
    const { repository } = worker;

    const slow = await repository.claimById(orderId);
    await expect(repository.claimById(orderId)).resolves.toBeNull();
    await database.advanceClock(4);
    const current = await repository.claimById(orderId);
    if (slow === null || current === null) {
      throw new Error('Both processes should have reserved the order');
    }

    await expect(repository.beginAttempt(slow)).resolves.toBeNull();
    await expect(repository.markPurchaseRequested(slow, 10, 3400)).resolves.toBe(false);
    await repository.release(slow);
    await expect(repository.claimById(orderId)).resolves.toBeNull();
    await expect(repository.beginAttempt(current)).resolves.toBe(1);
  });

  it('knows whether an order exists', async () => {
    const orderId = await database.createOrder(await database.createMerchant());
    await expect(worker.repository.exists(orderId)).resolves.toBe(true);
    await expect(worker.processCompensation.execute(randomUUID())).resolves.toBe('NOT_FOUND');
  });
});
