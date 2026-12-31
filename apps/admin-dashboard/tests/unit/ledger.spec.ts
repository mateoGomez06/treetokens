import { formatBalance, formatSheetDateTime } from '@/lib/format';
import { describeAuthor, toLedgerCsv } from '@/server/application/ledger-csv';
import type { LedgerEntry } from '@/server/application/ports/ledger.repository';
import { applyToBalance, exceedsDebt, parsePesos } from '@/server/domain/ledger';
import { can } from '@/server/domain/permissions';

const PAYMENT: LedgerEntry = {
  id: '01900000-0000-7000-8000-000000000000',
  kind: 'PAYMENT',
  side: 'CREDIT',
  amountCop: 60_000,
  merchantName: 'Tienda Demo S.A.S.',
  reference: 'BANCO-1',
  orderId: null,
  reason: null,
  registeredBy: 'operador@example.com',
  createdAt: new Date('2027-01-01T04:30:00Z'),
};

describe('amount typed by a person', () => {
  it.each([
    ['60000', 60_000],
    [' 60.000 ', 60_000],
    ['$ 1.234.567', 1_234_567],
    ['999999999999', 999_999_999_999],
  ])("reads '%s'", (text, amount) => expect(parsePesos(text)).toBe(amount));

  it.each(['', '0', '000', '-5', '60,000', '60.000,50', '60.00', '1.5', '1e5', '12 000', '1234.567', '9'.repeat(13)])(
    "refuses '%s' instead of guessing",
    (text) => expect(parsePesos(text)).toBeNull(),
  );
});

describe('balance', () => {
  it('goes up with a debit and down with a credit', () => {
    expect(applyToBalance(100_000, 'DEBIT', 60_000)).toBe(160_000);
    expect(applyToBalance(100_000, 'CREDIT', 60_000)).toBe(40_000);
  });

  it('warns only when a credit goes over the debt', () => {
    expect(exceedsDebt(100, 'CREDIT', 100)).toBe(false);
    expect(exceedsDebt(100, 'CREDIT', 101)).toBe(true);
    expect(exceedsDebt(-500, 'DEBIT', 100)).toBe(false);
  });

  it('says when it is in favor of the merchant', () => {
    expect(formatBalance(40_000)).toBe('$40.000');
    expect(formatBalance(0)).toBe('$0');
    expect(formatBalance(-40_000)).toBe('$40.000 a favor');
  });
});

describe('file of movements', () => {
  const linesOf = (...entries: LedgerEntry[]) => toLedgerCsv(entries).slice(1).split('\r\n');

  it('opens in Excel in Spanish, with the time of Colombia', () => {
    const file = toLedgerCsv([PAYMENT]);

    expect(file.startsWith('\uFEFFFecha;Comercio;Tipo;Referencia;Cobro COP;Pago COP;')).toBe(true);
    expect(linesOf(PAYMENT)[1]).toBe(
      '2026-12-31 23:30;Tienda Demo S.A.S.;Pago;BANCO-1;;60000;;operador@example.com',
    );
    expect(formatSheetDateTime(new Date('2026-12-30T05:05:00Z'))).toBe('2026-12-30 00:05');
  });

  it('puts each adjustment in the column of its side, without signs', () => {
    const adjustment = { ...PAYMENT, kind: 'ADJUSTMENT', reason: 'Pago repetido' } as const;

    expect(linesOf({ ...adjustment, side: 'DEBIT' })[1]).toContain(';Ajuste;BANCO-1;60000;;Pago');
    expect(linesOf({ ...adjustment, side: 'CREDIT' })[1]).toContain(';Ajuste;BANCO-1;;60000;Pago');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1'])("does not run '%s' as a formula", (text) => {
    expect(linesOf({ ...PAYMENT, merchantName: text })[1]).toContain(`;'${text};`);
  });

  it('keeps separators, quotes and line breaks inside their cell', () => {
    const file = toLedgerCsv([{ ...PAYMENT, reference: 'a;b "c"\nd' }]);

    expect(file).toContain(';"a;b ""c""\nd";');
  });

  it('says who registered it', () => {
    expect(describeAuthor(PAYMENT)).toBe('operador@example.com');
    expect(describeAuthor({ ...PAYMENT, registeredBy: null })).toBe('No se conoce');
    expect(describeAuthor({ ...PAYMENT, kind: 'CHARGE', registeredBy: null })).toBe('Sistema');
  });
});

describe('who can move an account', () => {
  it('leaves the adjustments to the administrators', () => {
    expect(can('STA_OPERATOR', 'billing.pay')).toBe(true);
    expect(can('STA_OPERATOR', 'billing.adjust')).toBe(false);
    expect(can('SUPERADMIN', 'billing.adjust')).toBe(true);
  });
});
