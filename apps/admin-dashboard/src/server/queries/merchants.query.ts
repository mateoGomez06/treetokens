import 'server-only';

import { z } from 'zod';

import type { PanelParams } from '@/lib/panel-url';

import type { MerchantDetail, MerchantSummary } from '../application/ports/merchant.repository';
import { getContainer } from '../container';
import { isInView, type MerchantView, parseMerchantView } from '../domain/merchant';
import { can } from '../domain/permissions';
import { requirePermission } from '../session';

const MerchantIdSchema = z.uuid();

export async function loadMerchantList(params: PanelParams): Promise<{
  readonly view: MerchantView;
  readonly counts: Readonly<Record<MerchantView, number>>;
  readonly merchants: readonly MerchantSummary[];
  readonly canManage: boolean;
}> {
  const staff = await requirePermission('merchants.view');
  const view = parseMerchantView(params.estado);
  const all = await getContainer().merchants.list();
  const inView = (candidate: MerchantView) =>
    all.filter(({ status }) => isInView(status, candidate));
  return {
    view,
    counts: {
      todos: all.length,
      activos: inView('activos').length,
      suspendidos: inView('suspendidos').length,
    },
    merchants: inView(view),
    canManage: can(staff.role, 'merchants.manage'),
  };
}

export async function loadMerchant(
  id: string,
): Promise<{ readonly merchant: MerchantDetail; readonly canManage: boolean } | null> {
  const staff = await requirePermission('merchants.view');
  const merchant = MerchantIdSchema.safeParse(id).success
    ? await getContainer().merchants.findById(id)
    : null;
  return merchant === null
    ? null
    : { merchant, canManage: can(staff.role, 'merchants.manage') };
}
