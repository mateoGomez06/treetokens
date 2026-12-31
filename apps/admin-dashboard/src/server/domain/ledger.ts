/** `CHARGE` is written by the worker with each purchase. The panel writes the other two. */
export type LedgerKind = 'CHARGE' | 'PAYMENT' | 'ADJUSTMENT';

/** `DEBIT` raises what the merchant owes and `CREDIT` lowers it. */
export const LEDGER_SIDES = ['DEBIT', 'CREDIT'] as const;

export type LedgerSide = (typeof LEDGER_SIDES)[number];

export const KIND_NAMES: Readonly<Record<LedgerKind, string>> = {
  CHARGE: 'Cobro',
  PAYMENT: 'Pago',
  ADJUSTMENT: 'Ajuste',
};

export const AMOUNT_ERROR = 'Escribe el valor en pesos enteros, por ejemplo 60.000.';

/** Dots only separate thousands. A comma means cents in Colombia, and the ledger has none. */
const PESOS_FORMAT = /^\$?\s*(\d{1,12}|\d{1,3}(?:\.\d{3}){1,3})$/;

/** Null for anything that is not a whole amount above zero. */
export function parsePesos(text: string): number | null {
  const digits = PESOS_FORMAT.exec(text.trim())?.[1];
  const amount = Number(digits?.replaceAll('.', '') ?? 0);
  return amount > 0 ? amount : null;
}

/** What the merchant would owe. Below zero, the balance is in its favor. */
export function applyToBalance(balanceCop: number, side: LedgerSide, amountCop: number): number {
  return side === 'DEBIT' ? balanceCop + amountCop : balanceCop - amountCop;
}

/** Paying more than the debt is allowed, but only when the person says so. */
export function exceedsDebt(balanceCop: number, side: LedgerSide, amountCop: number): boolean {
  return side === 'CREDIT' && applyToBalance(balanceCop, side, amountCop) < 0;
}
