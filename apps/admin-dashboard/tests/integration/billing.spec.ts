import { toLedgerCsv } from '@/server/application/ledger-csv';
import type {
  AccountStatement,
  LedgerPage,
  NewAdjustment,
  NewPayment,
  RegisterResult,
} from '@/server/application/ports/ledger.repository';
import { toUtcRange } from '@/server/domain/month';
import { PgLedgerRepository } from '@/server/infrastructure/postgres/pg-ledger.repository';
import { PgOrderReader } from '@/server/infrastructure/postgres/pg-order.reader';

import { TestDatabase } from '../support/test-database';

const NOVEMBER = toUtcRange({ year: 2026, month: 11 });
const DECEMBER = toUtcRange({ year: 2026, month: 12 });
/** The movements registered by a test have the real date. */
const ALWAYS = { from: new Date('2020-01-01T00:00:00Z'), to: new Date('2100-01-01T00:00:00Z') };

describe('Accounts of the merchants', () => {
  let database: TestDatabase;
  let ledger: PgLedgerRepository;
  let operatorId: string;
  let shopId: string;
  let otherId: string;

  const pay = async (changes: Partial<NewPayment> = {}): Promise<RegisterResult> =>
    ledger.register({
      kind: 'PAYMENT',
      merchantId: shopId,
      userId: operatorId,
      amountCop: 60_000,
      reference: 'BANCO-1',
      acceptsCredit: false,
      ...changes,
    });

  const adjust = async (changes: Partial<NewAdjustment> = {}): Promise<RegisterResult> =>
    ledger.register({
      kind: 'ADJUSTMENT',
      merchantId: shopId,
      userId: operatorId,
      amountCop: 60_000,
      side: 'DEBIT',
      reason: 'El pago era de otro comercio',
      reference: '3f0c9a52-6f0e-4b1c-9b53-0d6a3a3a1f10',
      acceptsCredit: false,
      ...changes,
    });

  async function statementOf(merchantId: string, range = ALWAYS): Promise<AccountStatement> {
    const found = (await ledger.listStatements(range)).find((row) => row.merchantId === merchantId);
    if (found === undefined) {
      throw new Error('The merchant has no statement');
    }
    return found;
  }

  /** The same check as SC-008, with the view of the database. */
  async function expectBalanced(): Promise<void> {
    expect(await database.count('v_merchant_balance_audit', 'discrepancy_cop <> 0')).toBe(0);
  }

  beforeAll(async () => {
    database = await TestDatabase.create('billing');
    ledger = new PgLedgerRepository(database.pool);
    operatorId = await database.createUser({ email: 'operador@example.com', password: 'x' });
    shopId = await database.createMerchant('tienda', 'Tienda');
    otherId = await database.createMerchant('otra', 'Otra');
  });

  afterAll(async () => database.close());

  beforeEach(async () => {
    await database.clearLedger();
  });

  describe('statement of a month', () => {
    beforeEach(async () => {
      const movements = [
        // Last second of November in Colombia, and first one of December.
        ['DEBIT_OFFSET', 100_000, '2026-12-01T04:59:59Z', undefined],
        ['DEBIT_OFFSET', 50_000, '2026-12-01T05:00:00Z', undefined],
        ['CREDIT_PAYMENT', 80_000, '2026-12-10T15:00:00Z', undefined],
        ['ADJUSTMENT', 5_000, '2026-12-11T15:00:00Z', { direction: 'DEBIT' }],
        ['ADJUSTMENT', 20_000, '2026-12-12T15:00:00Z', { direction: 'CREDIT' }],
        ['DEBIT_OFFSET', 7_000, '2027-01-01T05:00:00Z', undefined],
      ] as const;
      for (const [type, amountCop, createdAt, metadata] of movements) {
        await database.addMovement(shopId, { type, amountCop, createdAt, metadata });
      }
    });

    it('goes from the opening to the closing balance, in the time of Colombia', async () => {
      expect(await statementOf(shopId, DECEMBER)).toEqual({
        merchantId: shopId,
        code: 'tienda',
        name: 'Tienda',
        openingCop: 100_000,
        chargesCop: 50_000,
        paymentsCop: 80_000,
        adjustmentsCop: -15_000,
        closingCop: 55_000,
        movementCount: 4,
        balanceCop: 62_000,
        discrepancyCop: 0,
      });
      expect(await statementOf(shopId, NOVEMBER)).toMatchObject({
        openingCop: 0,
        closingCop: 100_000,
      });
    });

    it('includes the merchants without movements, in zero', async () => {
      expect(await statementOf(otherId, DECEMBER)).toMatchObject({
        openingCop: 0,
        chargesCop: 0,
        closingCop: 0,
        movementCount: 0,
      });
    });

    it('gives a file that adds up to the same as the screen', async () => {
      await database.addMovement(otherId, {
        type: 'DEBIT_OFFSET',
        amountCop: 999,
        createdAt: '2026-12-05T15:00:00Z',
      });
      const sumOf = async (merchantCode: string | null): Promise<number> => {
        const entries = await ledger.listAll({ range: DECEMBER, merchantCode });
        const rows = toLedgerCsv(entries).trim().split('\r\n').slice(1);
        return rows
          .map((row) => row.split(';'))
          .reduce((sum, cells) => sum + Number(cells[4]) - Number(cells[5]), 0);
      };

      const { openingCop, closingCop } = await statementOf(shopId, DECEMBER);
      expect(await sumOf('tienda')).toBe(closingCop - openingCop);
      expect(await sumOf(null)).toBe(closingCop - openingCop + 999);
      expect(await sumOf('no-existe')).toBe(0);
    });

    it('goes through every page, newest first, without repeating or skipping', async () => {
      const seen: number[] = [];
      let after: LedgerPage['next'] = null;
      do {
        const page: LedgerPage = await ledger.list({
          range: DECEMBER,
          merchantCode: 'tienda',
          after,
          limit: 3,
        });
        seen.push(...page.entries.map(({ amountCop }) => amountCop));
        after = page.next;
      } while (after !== null);

      expect(seen).toEqual([20_000, 5_000, 80_000, 50_000]);
    });
  });

  it('shows the order of each charge', async () => {
    const orderId = await database.createOrder('tienda', { externalOrderId: 'ORD-7' });
    await database.addMovement(shopId, {
      type: 'DEBIT_OFFSET',
      amountCop: 500,
      reference: orderId,
      metadata: { external_order_id: 'ORD-7' },
    });

    expect(await ledger.listAll({ range: ALWAYS, merchantCode: null })).toMatchObject([
      { kind: 'CHARGE', side: 'DEBIT', reference: 'ORD-7', orderId, registeredBy: null },
    ]);
  });

  it('warns when the stored balance is not the sum of the movements', async () => {
    await database.addDebt(shopId, 1000);
    await database.pool.query('UPDATE merchants SET current_balance_cop = 1300 WHERE id = $1', [
      shopId,
    ]);

    expect(await statementOf(shopId)).toMatchObject({ balanceCop: 1300, discrepancyCop: 300 });
  });

  it('offers the months that only have movements', async () => {
    await database.addMovement(shopId, {
      type: 'DEBIT_OFFSET',
      amountCop: 500,
      createdAt: '2026-03-05T12:00:00Z',
    });

    expect(await new PgOrderReader(database.pool).firstActivityDate()).toEqual(
      new Date('2026-03-05T12:00:00Z'),
    );
  });

  describe('payment', () => {
    beforeEach(async () => database.addDebt(shopId, 100_000));

    it('lowers the debt by exactly its value and keeps who registered it', async () => {
      expect(await pay()).toEqual({
        kind: 'REGISTERED',
        merchantName: 'Tienda',
        balanceCop: 40_000,
      });

      const page = await ledger.list({ range: ALWAYS, merchantCode: null, after: null, limit: 1 });
      expect(page.entries).toMatchObject([
        {
          kind: 'PAYMENT',
          side: 'CREDIT',
          amountCop: 60_000,
          reference: 'BANCO-1',
          registeredBy: 'operador@example.com',
        },
      ]);
      const log = await database.pool.query('SELECT * FROM admin_audit_log');
      expect(log.rows).toMatchObject([
        {
          user_id: operatorId,
          action: 'ledger.payment',
          entity_type: 'ledger',
          entity_id: page.entries[0]?.id,
          changes: {
            merchant_id: shopId,
            amount_cop: 60_000,
            previous_balance_cop: 100_000,
            resulting_balance_cop: 40_000,
          },
        },
      ]);
      await expectBalanced();
    });

    it('is registered once when 50 identical ones arrive together (SC-006)', async () => {
      const results = await Promise.all(Array.from({ length: 50 }, async () => pay()));

      expect(results.filter(({ kind }) => kind === 'REGISTERED')).toHaveLength(1);
      expect(results.filter(({ kind }) => kind === 'DUPLICATE_REFERENCE')).toHaveLength(49);
      expect(await database.count('merchant_ledger', "entry_type = 'CREDIT_PAYMENT'")).toBe(1);
      expect(await database.count('admin_audit_log')).toBe(1);
      expect((await statementOf(shopId)).balanceCop).toBe(40_000);
      await expectBalanced();
    });

    it('recognizes a repeated reference and shows the first payment, even without debt', async () => {
      await pay({ amountCop: 100_000 });

      expect(await pay({ amountCop: 5, reference: ' banco-1 ' })).toMatchObject({
        kind: 'DUPLICATE_REFERENCE',
        existing: { amountCop: 100_000, reference: 'BANCO-1', merchantName: 'Tienda' },
      });
    });

    it('accepts the same reference for another merchant', async () => {
      await database.addDebt(otherId, 100_000);
      await pay();

      expect(await pay({ merchantId: otherId })).toMatchObject({ kind: 'REGISTERED' });
    });

    it('above the debt needs the person to accept it', async () => {
      const above = { amountCop: 100_001 };

      expect(await pay(above)).toEqual({ kind: 'EXCEEDS_DEBT', balanceCop: 100_000 });
      expect(await database.count('merchant_ledger', "entry_type = 'CREDIT_PAYMENT'")).toBe(0);
      expect(await pay({ ...above, acceptsCredit: true })).toMatchObject({ balanceCop: -1 });
      await expectBalanced();
    });

    it('adds up with the charges that the worker books at the same time', async () => {
      await Promise.all(
        Array.from({ length: 20 }, async (_, index) =>
          index % 2 === 0
            ? pay({ amountCop: 1000, reference: `BANCO-${index}` })
            : database.addDebt(shopId, 500),
        ),
      );

      expect((await statementOf(shopId)).balanceCop).toBe(100_000 - 10_000 + 5_000);
      await expectBalanced();
    });

    it('needs a merchant that exists', async () => {
      expect(await pay({ merchantId: operatorId })).toEqual({ kind: 'MERCHANT_NOT_FOUND' });
    });

    it('leaves nothing behind when the change log cannot be written', async () => {
      await expect(pay({ userId: shopId })).rejects.toThrow(/admin_audit_log/);

      expect((await statementOf(shopId)).balanceCop).toBe(100_000);
      await expectBalanced();
    });
  });

  describe('adjustment', () => {
    it('corrects a wrong payment, which stays visible', async () => {
      await database.addDebt(shopId, 100_000);
      await pay();

      expect(await adjust()).toMatchObject({ kind: 'REGISTERED', balanceCop: 100_000 });

      const entries = await ledger.listAll({ range: ALWAYS, merchantCode: 'tienda' });
      expect(entries.map(({ kind, side, reason }) => [kind, side, reason])).toEqual([
        ['CHARGE', 'DEBIT', null],
        ['PAYMENT', 'CREDIT', null],
        ['ADJUSTMENT', 'DEBIT', 'El pago era de otro comercio'],
      ]);
      expect(await database.count('admin_audit_log', "action = 'ledger.adjustment'")).toBe(1);
      expect(await database.count('admin_audit_log', "changes::text LIKE '%otro comercio%'")).toBe(0);
      await expectBalanced();
    });

    it('can lower the debt, and the same form counts once', async () => {
      await database.addDebt(shopId, 100_000);

      const results = await Promise.all([adjust({ side: 'CREDIT' }), adjust({ side: 'CREDIT' })]);

      expect(results.map(({ kind }) => kind).sort()).toEqual(['DUPLICATE_REFERENCE', 'REGISTERED']);
      expect(await statementOf(shopId)).toMatchObject({
        adjustmentsCop: -60_000,
        balanceCop: 40_000,
      });
      await expectBalanced();
    });
  });
});
