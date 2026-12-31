import 'server-only';

import { z } from 'zod';

import type { PanelParams } from '@/lib/panel-url';

import type {
  AccountsOverview,
  MerchantOption,
  MonthTotals,
  OrderDetail,
  OrderPage,
} from '../application/ports/order.reader';
import { getContainer } from '../container';
import {
  addMonths,
  currentMonth,
  formatMonthKey,
  formatMonthName,
  listMonths,
  type Month,
  toUtcRange,
} from '../domain/month';
import type { Staff } from '../domain/permissions';
import { requirePermission } from '../session';
import { type OrderFilters, toOrderFilters } from './order-filters';

const PAGE_SIZE = 50;
const RECENT_ORDERS = 6;

const OrderIdSchema = z.uuid();

export interface MonthOption {
  readonly key: string;
  readonly name: string;
}

function toMonthOption(month: Month): MonthOption {
  return { key: formatMonthKey(month), name: formatMonthName(month) };
}

export async function loadShell(): Promise<{
  readonly staff: Staff;
  readonly months: readonly MonthOption[];
  readonly pendingFailures: number;
}> {
  const staff = await requirePermission('orders.view');
  const { orders, failures } = getContainer();
  const latest = currentMonth(new Date());
  const [firstDate, pending] = await Promise.all([
    orders.firstActivityDate(),
    failures.countPending(),
  ]);
  const first = firstDate === null ? latest : currentMonth(firstDate);
  return {
    staff,
    months: listMonths(first, latest).map(toMonthOption),
    pendingFailures: pending.total,
  };
}

export async function loadSummary(params: PanelParams): Promise<{
  readonly isTest: boolean;
  readonly monthName: string;
  readonly totals: MonthTotals;
  readonly previousMonthName: string;
  readonly previousTotals: MonthTotals;
  readonly accounts: AccountsOverview;
  readonly recent: OrderPage;
}> {
  await requirePermission('orders.view');
  const { orders } = getContainer();
  const { month, isTest } = toOrderFilters(params, new Date());
  const previousMonth = addMonths(month, -1);
  const scope = { isTest, range: toUtcRange(month), merchantCode: null };

  const [totals, previousTotals, accounts, recent] = await Promise.all([
    orders.monthTotals(scope),
    orders.monthTotals({ ...scope, range: toUtcRange(previousMonth) }),
    orders.accountsOverview(),
    orders.list({ ...scope, group: null, after: null, limit: RECENT_ORDERS }),
  ]);
  return {
    isTest,
    monthName: formatMonthName(month),
    totals,
    previousMonthName: formatMonthName(previousMonth),
    previousTotals,
    accounts,
    recent,
  };
}

export async function loadOrderList(params: PanelParams): Promise<{
  readonly filters: OrderFilters;
  readonly monthName: string;
  readonly totals: MonthTotals;
  readonly page: OrderPage;
  readonly merchants: readonly MerchantOption[];
}> {
  await requirePermission('orders.view');
  const { orders } = getContainer();
  const filters = toOrderFilters(params, new Date());
  const scope = {
    isTest: filters.isTest,
    range: toUtcRange(filters.month),
    merchantCode: filters.merchantCode,
  };

  const [totals, page, merchants] = await Promise.all([
    orders.monthTotals(scope),
    orders.list({ ...scope, group: filters.group, after: filters.after, limit: PAGE_SIZE }),
    orders.listMerchants(),
  ]);
  return { filters, monthName: formatMonthName(filters.month), totals, page, merchants };
}

export async function loadOrder(id: string): Promise<OrderDetail | null> {
  await requirePermission('orders.view');
  return OrderIdSchema.safeParse(id).success ? getContainer().orders.findById(id) : null;
}
