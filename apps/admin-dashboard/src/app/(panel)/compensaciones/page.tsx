import type { Metadata } from 'next';

import { PageLinks, StatusTabs } from '@/components/ListNavigation';
import { MerchantFilter } from '@/components/MerchantFilter';
import { OrderSearch } from '@/components/OrderSearch';
import { OrdersTable } from '@/components/OrdersTable';
import { formatInt } from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import { loadOrderList } from '@/server/queries/orders.query';

export const metadata: Metadata = { title: 'Compensaciones' };

const PATH = '/compensaciones';

export default async function OrdersPage({ searchParams }: PageProps<'/compensaciones'>) {
  const params = readParams(await searchParams);
  const { filters, monthName, totals, page, merchants } = await loadOrderList(params);
  const { completada, procesando, pendiente, error } = totals.orders;

  const tabs = [
    { group: null, label: 'Todas', count: completada + procesando + pendiente + error },
    { group: 'completada', label: 'Completadas', count: completada },
    { group: 'procesando', label: 'Procesando', count: procesando },
    { group: 'pendiente', label: 'Pendientes', count: pendiente },
    { group: 'error', label: 'Con error', count: error },
  ] as const;

  return (
    <>
      <h1 className="font-headline text-[22px] font-bold tracking-tight">
        Compensaciones de {monthName}
      </h1>
      {/* Another month or filter starts over, without the previous search. */}
      <OrderSearch key={panelHref(PATH, params)} params={params}>
        <div className="flex items-center justify-between gap-3">
          <StatusTabs
            params={params}
            path={PATH}
            tabs={tabs.map(({ group, label, count }) => ({
              estado: group ?? undefined,
              label: `${label} (${formatInt(count)})`,
              isActive: filters.group === group,
            }))}
          />
          <MerchantFilter merchants={merchants} params={params} />
        </div>

        <section className="overflow-hidden rounded-[20px] border border-slate-200/70 bg-surface shadow-card">
          <OrdersTable
            emptyText={`No hay órdenes en ${monthName} con estos filtros.`}
            orders={page.orders}
            params={params}
          />
          <PageLinks
            isFirstPage={filters.after === null}
            next={page.next}
            params={params}
            path={PATH}
          />
        </section>
      </OrderSearch>
    </>
  );
}
