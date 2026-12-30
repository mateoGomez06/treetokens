import 'server-only';

import { z } from 'zod';

import type { PanelParams } from '@/lib/panel-url';

import type {
  FailureDetail,
  FailurePage,
  PendingFailures,
} from '../application/ports/failure.repository';
import { getContainer } from '../container';
import { type FailureView, parseFailureView } from '../domain/failure-state';
import { parseCursor } from '../domain/page-cursor';
import { requirePermission } from '../session';

const PAGE_SIZE = 50;

const FailureIdSchema = z.uuid();

export async function loadFailureList(params: PanelParams): Promise<{
  readonly view: FailureView;
  readonly isFirstPage: boolean;
  readonly pending: PendingFailures;
  readonly page: FailurePage;
}> {
  await requirePermission('failures.view');
  const { failures } = getContainer();
  const view = parseFailureView(params.estado);
  const after = parseCursor(params.desde);
  const [pending, page] = await Promise.all([
    failures.countPending(),
    failures.list({ view, after, limit: PAGE_SIZE }),
  ]);
  return { view, isFirstPage: after === null, pending, page };
}

export async function loadFailure(id: string): Promise<FailureDetail | null> {
  await requirePermission('failures.view');
  return FailureIdSchema.safeParse(id).success ? getContainer().failures.findById(id) : null;
}
