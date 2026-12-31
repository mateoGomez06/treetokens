import { parsePesos } from './ledger';

/** `INACTIVE` is shown, but the panel neither sets it nor leaves it. */
export type MerchantStatus = 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';

/** Pages of the list. The word is the one used in the address. */
export const MERCHANT_VIEWS = ['todos', 'activos', 'suspendidos'] as const;

export type MerchantView = (typeof MERCHANT_VIEWS)[number];

export function parseMerchantView(value: string | undefined): MerchantView {
  return MERCHANT_VIEWS.find((view) => view === value) ?? 'todos';
}

export function isInView(status: MerchantStatus, view: MerchantView): boolean {
  return view === 'todos' || status === (view === 'activos' ? 'ACTIVE' : 'SUSPENDED');
}

/** Far above any real rate. It stops a typing mistake from reaching every new order. */
export const MAX_RATE_COP = 1_000_000;

export const RATE_ERROR = 'Escribe la tarifa en pesos enteros, entre 1 y 1.000.000.';

export function parseRate(text: string): number | null {
  const rate = parsePesos(text);
  return rate !== null && rate <= MAX_RATE_COP ? rate : null;
}

/** Time for the shop to change its key without losing sales. */
export const KEY_GRACE_HOURS = 24;
