import 'server-only';

import type { PanelParams } from '@/lib/panel-url';

import { toLedgerCsv } from '../application/ledger-csv';
import type { AccountStatement, LedgerPage } from '../application/ports/ledger.repository';
import { getContainer } from '../container';
import { formatMonthKey, formatMonthName, toUtcRange } from '../domain/month';
import { can } from '../domain/permissions';
import { findStaff, requirePermission } from '../session';
import { toOrderFilters } from './order-filters';

const PAGE_SIZE = 50;

export async function loadBilling(params: PanelParams): Promise<{
  readonly monthKey: string;
  readonly monthName: string;
  readonly merchantCode: string | null;
  readonly canAdjust: boolean;
  /** Every merchant. The filter only applies to `statements` and `page`. */
  readonly accounts: readonly AccountStatement[];
  readonly statements: readonly AccountStatement[];
  readonly page: LedgerPage;
  readonly isFirstPage: boolean;
}> {
  const staff = await requirePermission('billing.view');
  const { ledger } = getContainer();
  const { month, merchantCode, after } = toOrderFilters(params, new Date());
  const range = toUtcRange(month);
  const [accounts, page] = await Promise.all([
    ledger.listStatements(range),
    ledger.list({ range, merchantCode, after, limit: PAGE_SIZE }),
  ]);
  return {
    monthKey: formatMonthKey(month),
    monthName: formatMonthName(month),
    merchantCode,
    canAdjust: can(staff.role, 'billing.adjust'),
    accounts,
    statements: accounts.filter(({ code }) => merchantCode === null || code === merchantCode),
    page,
    isFirstPage: after === null,
  };
}

/** Null without a session: a download cannot be sent to the sign-in page. */
export async function exportMovements(
  params: PanelParams,
): Promise<{ readonly fileName: string; readonly content: string } | null> {
  const staff = await findStaff();
  if (staff === null || !can(staff.role, 'billing.view')) {
    return null;
  }
  const { month, merchantCode } = toOrderFilters(params, new Date());
  const entries = await getContainer().ledger.listAll({ range: toUtcRange(month), merchantCode });
  // The code goes in a header, so only plain characters are kept.
  const suffix = merchantCode === null ? '' : `-${merchantCode.replace(/[^\w-]/g, '_')}`;
  return {
    fileName: `movimientos-${formatMonthKey(month)}${suffix}.csv`,
    content: toLedgerCsv(entries),
  };
}
