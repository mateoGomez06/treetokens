import { parseMonth, toUtcRange } from '@/server/domain/month';
import type { OrderListQuery } from '@/server/application/ports/order.reader';
import { PgOrderReader } from '@/server/infrastructure/postgres/pg-order.reader';

import { TestDatabase } from '../support/test-database';

const NOVEMBER = toUtcRange(parseMonth('2026-11') ?? { year: 2026, month: 11 });
const DECEMBER = toUtcRange(parseMonth('2026-12') ?? { year: 2026, month: 12 });
const IN_DECEMBER = '2026-12-10T15:00:00.000Z';

describe('Orders shown in the panel', () => {
  let database: TestDatabase;
  let orders: PgOrderReader;

  function query(changes: Partial<OrderListQuery> = {}): OrderListQuery {
    return {
      isTest: false,
      range: DECEMBER,
      merchantCode: null,
      group: null,
      after: null,
      limit: 50,
      ...changes,
    };
  }

  beforeAll(async () => {
    database = await TestDatabase.create('orders');
    orders = new PgOrderReader(database.pool);
    await database.createMerchant('otra-tienda', 'Otra tienda');
  });

  afterAll(async () => database.close());

  beforeEach(async () => database.pool.query('TRUNCATE compensations, dlq_events CASCADE'));

  describe('totals of the month', () => {
    it('add purchased orders only, and count every order in exactly one group', async () => {
      const createdAt = IN_DECEMBER;
      await database.createOrder('tienda-demo', { bonos: 2, createdAt });
      await database.createOrder('tienda-demo', { bonos: 3, emailStatus: 'FAILED', createdAt });
      await database.createOrder('tienda-demo', { bonos: 9, status: 'PENDING', createdAt });
      await database.createOrder('tienda-demo', { bonos: 9, status: 'PROCESSING', createdAt });
      await database.createOrder('tienda-demo', { bonos: 9, status: 'FAILED', createdAt });

      expect(await orders.monthTotals(query())).toEqual({
        bonos: 5,
        kgCo2: 50,
        valueCop: 2500,
        orders: { completada: 1, procesando: 1, pendiente: 1, error: 2 },
      });
    });

    it('never mix real and test orders', async () => {
      await database.createOrder('tienda-demo', { bonos: 1, createdAt: IN_DECEMBER });
      await database.createOrder('tienda-demo', {
        bonos: 7,
        isTest: true,
        emailStatus: 'PENDING',
        createdAt: IN_DECEMBER,
      });

      expect((await orders.monthTotals(query())).bonos).toBe(1);
      expect((await orders.monthTotals(query({ isTest: true }))).bonos).toBe(7);
    });

    it('change month at midnight in Colombia, not in UTC', async () => {
      await database.createOrder('tienda-demo', { bonos: 1, createdAt: '2026-12-01T04:59:59.999Z' });
      await database.createOrder('tienda-demo', { bonos: 4, createdAt: '2026-12-01T05:00:00.000Z' });

      expect((await orders.monthTotals(query({ range: NOVEMBER }))).bonos).toBe(1);
      expect((await orders.monthTotals(query())).bonos).toBe(4);
    });

    it('are zero in a month without orders', async () => {
      expect(await orders.monthTotals(query())).toEqual({
        bonos: 0,
        kgCo2: 0,
        valueCop: 0,
        orders: { completada: 0, procesando: 0, pendiente: 0, error: 0 },
      });
    });
  });

  describe('list', () => {
    it('filters by group and merchant', async () => {
      const createdAt = IN_DECEMBER;
      await database.createOrder('tienda-demo', { externalOrderId: 'A', createdAt });
      await database.createOrder('otra-tienda', { externalOrderId: 'B', createdAt });
      await database.createOrder('otra-tienda', {
        externalOrderId: 'C',
        emailStatus: 'FAILED',
        createdAt,
      });

      const idsOf = async (changes: Partial<OrderListQuery>): Promise<string[]> =>
        (await orders.list(query(changes))).orders.map((order) => order.externalOrderId).sort();

      expect(await idsOf({})).toEqual(['A', 'B', 'C']);
      expect(await idsOf({ merchantCode: 'otra-tienda' })).toEqual(['B', 'C']);
      expect(await idsOf({ merchantCode: 'otra-tienda', group: 'error' })).toEqual(['C']);
      expect(await idsOf({ merchantCode: 'no-existe' })).toEqual([]);
    });

    it('walks every page without repeating or skipping, even with equal dates', async () => {
      const ids: string[] = [];
      for (let index = 0; index < 7; index += 1) {
        ids.push(await database.createOrder('tienda-demo', { createdAt: IN_DECEMBER }));
      }

      const seen: string[] = [];
      let after: OrderListQuery['after'] = null;
      do {
        const page = await orders.list(query({ limit: 3, after }));
        expect(page.orders.length).toBeLessThanOrEqual(3);
        seen.push(...page.orders.map((order) => order.id));
        after = page.next;
      } while (after !== null);

      expect(seen).toHaveLength(7);
      expect(new Set(seen)).toEqual(new Set(ids));
    });

    it('shows a partly hidden email', async () => {
      await database.createOrder('tienda-demo', {
        customerEmail: 'maria.gomez@example.com',
        createdAt: IN_DECEMBER,
      });

      const page = await orders.list(query());
      expect(page.orders[0]?.maskedEmail).toBe('m•••@example.com');
      expect(JSON.stringify(page)).not.toContain('maria.gomez');
    });
  });

  describe('search', () => {
    beforeEach(async () => {
      await database.createOrder('tienda-demo', {
        externalOrderId: 'ORD-1001',
        customerEmail: 'Ana@example.com',
        txId: 'CT-555',
        createdAt: '2026-11-10T15:00:00.000Z',
      });
      await database.createOrder('otra-tienda', {
        externalOrderId: 'ORD-2002',
        customerEmail: 'luis@example.com',
        isTest: true,
        createdAt: IN_DECEMBER,
      });
    });

    it.each([
      ['the full order number', 'ORD-1001', ['ORD-1001']],
      ['the start of the number, in any month', 'ORD-', ['ORD-2002', 'ORD-1001']],
      ['lower case', 'ord-2', ['ORD-2002']],
      ['the email, whatever its case', 'ana@EXAMPLE.com', ['ORD-1001']],
      ['the purchase reference', 'CT-5', ['ORD-1001']],
      ['only part of an email', 'ana@example', []],
      ['a wildcard, as plain text', '%%%', []],
    ])('by %s', async (_case, text, expected) => {
      const page = await orders.search(text, 50);

      expect(page.orders.map((order) => order.externalOrderId)).toEqual(expected);
    });

    it('says when there are more results than it shows', async () => {
      expect((await orders.search('ORD-', 1)).next).not.toBeNull();
      expect((await orders.search('ORD-', 2)).next).toBeNull();
    });
  });

  describe('detail', () => {
    it('has everything an operator needs to answer', async () => {
      const id = await database.createOrder('tienda-demo', {
        externalOrderId: 'ORD-1',
        bonos: 2,
        customerEmail: 'ana@example.com',
        txId: 'CT-1',
        certificateUrl: 'https://certificados.example.com/1.pdf',
        createdAt: IN_DECEMBER,
      });

      expect(await orders.findById(id)).toMatchObject({
        externalOrderId: 'ORD-1',
        merchantName: 'Tienda Demo S.A.S.',
        customerName: 'María Gómez',
        customerEmail: 'ana@example.com',
        bonos: 2,
        amountCustomerCop: 2000,
        costMerchantCop: 1000,
        kgCo2: 20,
        fxRate: 4012.35,
        purchase: { vintageYear: 2019, txId: 'CT-1', cost: { amount: 0.05, currency: 'USD' } },
        group: 'completada',
        isPurchased: true,
        emailStatus: 'SENT',
        certificate: { kind: 'AVAILABLE', url: 'https://certificados.example.com/1.pdf' },
        failure: null,
      });
    });

    it('explains the failure and does not invent a cost', async () => {
      const id = await database.createOrder('tienda-demo', {
        status: 'FAILED',
        lastError: 'CLIMATETRADE_HTTP_500: server exploded',
      });

      expect(await orders.findById(id)).toMatchObject({
        group: 'error',
        isPurchased: false,
        kgCo2: null,
        purchase: { txId: null, cost: null },
        certificate: { kind: 'NOT_READY' },
        failure: { code: 'CLIMATETRADE_HTTP_500' },
      });
    });

    it('is null when the order does not exist', async () => {
      expect(await orders.findById('01900000-0000-7000-8000-000000000000')).toBeNull();
    });
  });

  it('summarizes merchants, debt and unresolved failures', async () => {
    const debtor = await database.createMerchant('deudor', 'Deudor');
    await database.createMerchant('suspendido', 'Suspendido', 'SUSPENDED');
    const creditor = await database.createMerchant('saldo-a-favor', 'Saldo a favor');
    await database.addDebt(debtor, 3000);
    await database.pool.query(
      `INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id)
       VALUES ($1, 'CREDIT_PAYMENT', 500, 'PAGO-1')`,
      [creditor],
    );
    await database.pool.query(
      `INSERT INTO dlq_events (payload_raw, error_code, is_resolved)
       VALUES ('{}', 'INVALID_EVENT', false), ('{}', 'INVALID_EVENT', true)`,
    );

    expect(await orders.accountsOverview()).toEqual({
      merchantCount: 5,
      activeMerchants: 4,
      suspendedMerchants: 1,
      debtCop: 3000,
      unresolvedFailures: 1,
      topDebtors: [{ code: 'deudor', name: 'Deudor', balanceCop: 3000 }],
    });
  });

  it('finds the first order, real or test, to know which months to offer', async () => {
    await database.clearLedger();
    expect(await orders.firstActivityDate()).toBeNull();
    await database.createOrder('tienda-demo', { createdAt: IN_DECEMBER });
    await database.createOrder('tienda-demo', {
      isTest: true,
      createdAt: '2026-10-05T12:00:00.000Z',
    });

    expect(await orders.firstActivityDate()).toEqual(new Date('2026-10-05T12:00:00.000Z'));
  });

  it('lists the merchants by name', async () => {
    const names = (await orders.listMerchants()).map((merchant) => merchant.name);

    expect(names).toContain('Otra tienda');
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'es')));
  });
});
