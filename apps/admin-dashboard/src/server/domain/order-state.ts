export type EmailStatus = 'PENDING' | 'SENT' | 'FAILED';

/**
 * Every order belongs to exactly one group, so the groups always add up to the total.
 * An order whose email failed is paid and purchased, but it still needs an operator: `error`.
 */
export const ORDER_GROUPS = ['completada', 'procesando', 'pendiente', 'error'] as const;

export type OrderGroup = (typeof ORDER_GROUPS)[number];

export function parseOrderGroup(value: string | undefined): OrderGroup | null {
  return ORDER_GROUPS.find((group) => group === value) ?? null;
}
