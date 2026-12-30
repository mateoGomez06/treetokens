import type { PanelParams } from '@/lib/panel-url';

import { currentMonth, isBefore, type Month, parseMonth } from '../domain/month';
import { type OrderGroup, parseOrderGroup } from '../domain/order-state';
import { type PageCursor, parseCursor } from '../domain/page-cursor';

export interface OrderFilters {
  readonly month: Month;
  readonly isTest: boolean;
  readonly group: OrderGroup | null;
  readonly merchantCode: string | null;
  readonly after: PageCursor | null;
}

const MERCHANT_CODE_FORMAT = /^[^\p{Cc}]{1,50}$/u;

/** Anything not valid in the address falls back to the usual view. */
export function toOrderFilters(params: PanelParams, now: Date): OrderFilters {
  const latest = currentMonth(now);
  const requested = parseMonth(params.mes);
  const merchantCode = params.comercio ?? '';
  return {
    month: requested === null || isBefore(latest, requested) ? latest : requested,
    isTest: params.ambiente === 'prueba',
    group: parseOrderGroup(params.estado),
    merchantCode: MERCHANT_CODE_FORMAT.test(merchantCode) ? merchantCode : null,
    after: parseCursor(params.desde),
  };
}
