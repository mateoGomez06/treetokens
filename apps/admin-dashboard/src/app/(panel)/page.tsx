import { ArrowUpRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';

import { OrdersTable } from '@/components/OrdersTable';
import { formatCo2, formatCop, formatInt } from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import type { OrderGroup } from '@/server/domain/order-state';
import { loadSummary } from '@/server/queries/orders.query';

export const metadata: Metadata = { title: 'Resumen' };

const CARD = 'rounded-[20px] border border-slate-200/70 bg-surface shadow-card';

export default async function SummaryPage({ searchParams }: PageProps<'/'>) {
  const params = readParams(await searchParams);
  const { isTest, monthName, totals, previousMonthName, previousTotals, accounts, recent } =
    await loadSummary(params);
  const { mes, ambiente } = params;
  const orderCount = Object.values(totals.orders).reduce((sum, count) => sum + count, 0);

  const cards: readonly { group: OrderGroup; label: string; note: string }[] = [
    { group: 'completada', label: 'Completadas', note: `de ${formatInt(orderCount)} ${orderCount === 1 ? 'orden' : 'órdenes'}` },
    { group: 'procesando', label: 'Procesando', note: 'El sistema las está atendiendo' },
    { group: 'pendiente', label: 'Pendientes', note: 'Esperan su turno' },
    {
      group: 'error',
      label: 'Con error',
      note: `${formatInt(accounts.unresolvedFailures)} sin resolver en todos los meses`,
    },
  ];

  return (
    <>
      <h1 className="font-headline text-[22px] font-bold tracking-tight">Resumen de {monthName}</h1>

      <section className="grid grid-cols-12 gap-4">
        <div className="col-span-7 rounded-[20px] border border-mint-soft bg-mint p-5 shadow-card">
          <p className="text-xs font-medium text-mint-muted">
            {isTest ? 'Bonos simulados' : 'Bonos comprados'}
          </p>
          <p className="mt-1 font-headline text-[38px] font-bold leading-none tracking-tight text-mint-ink tabular-nums">
            {formatInt(totals.bonos)}
          </p>
          <p className="mt-2 text-xs text-mint-muted">
            {previousMonthName}: {formatInt(previousTotals.bonos)}
          </p>
          <dl className="mt-4 flex gap-10 border-t border-mint-soft pt-3 text-mint-muted">
            <div>
              <dt className="text-xs">CO₂ compensado</dt>
              <dd className="font-headline text-lg font-bold text-forest tabular-nums">
                {formatCo2(totals.kgCo2)}
              </dd>
            </div>
            <div>
              <dt className="text-xs">
                {isTest ? 'Valor simulado, sin cobro' : 'Cobrado a los comercios'}
              </dt>
              <dd className="font-headline text-lg font-bold text-forest tabular-nums">
                {formatCop(totals.valueCop)}
              </dd>
            </div>
          </dl>
        </div>

        <div className={`${CARD} col-span-5 p-5`}>
          <p className="text-xs font-medium text-ink-secondary">Deuda actual de los comercios</p>
          <p className="mt-1 font-headline text-[34px] font-bold leading-tight tracking-tight tabular-nums">
            {formatCop(accounts.debtCop)}
          </p>
          <p className="mt-1 text-xs text-ink-secondary">
            Suma de todos los meses. No incluye órdenes de prueba.
          </p>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-ink-secondary">
            <strong className="text-ink tabular-nums">{formatInt(accounts.activeMerchants)}</strong>{' '}
            de {formatInt(accounts.merchantCount)}{' '}
            {accounts.merchantCount === 1 ? 'comercio activo' : 'comercios activos'}
            {accounts.suspendedMerchants > 0 && (
              <span className="font-medium text-danger-ink">
                {' '}
                · {formatInt(accounts.suspendedMerchants)}{' '}
                {accounts.suspendedMerchants === 1 ? 'suspendido' : 'suspendidos'}
              </span>
            )}
          </p>
        </div>
      </section>

      <section aria-label="Órdenes por estado" className="grid grid-cols-4 gap-4">
        {cards.map(({ group, label, note }) => {
          const count = totals.orders[group];
          const isAlert = group === 'error' && count > 0;
          return (
            <Link
              className={`rounded-[20px] border p-4 shadow-card transition-colors ${
                isAlert
                  ? 'border-rose-200 bg-rose-50 text-danger-ink hover:border-rose-300'
                  : 'border-slate-200/70 bg-surface hover:border-slate-300'
              }`}
              href={panelHref('/compensaciones', { mes, ambiente, estado: group })}
              key={group}
            >
              <p className="text-xs font-semibold">{label}</p>
              <p className="mt-1.5 font-headline text-2xl font-bold tabular-nums">
                {formatInt(count)}
              </p>
              <p className={`mt-0.5 text-[11px] ${isAlert ? '' : 'text-ink-secondary'}`}>{note}</p>
            </Link>
          );
        })}
      </section>

      <section className="grid grid-cols-12 items-start gap-4">
        <div className={`${CARD} col-span-12 overflow-hidden xl:col-span-8`}>
          <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-3.5">
            <h2 className="font-headline text-sm font-semibold">Órdenes más recientes</h2>
            <Link
              className="inline-flex items-center gap-1 text-xs font-semibold text-forest hover:underline"
              href={panelHref('/compensaciones', { mes, ambiente })}
            >
              Ver todas
              <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          </div>
          <OrdersTable
            emptyText={`No hay órdenes en ${monthName}.`}
            orders={recent.orders}
            params={{ mes, ambiente }}
          />
        </div>

        <div className={`${CARD} col-span-12 xl:col-span-4`}>
          <h2 className="border-b border-slate-200/70 px-5 py-3.5 font-headline text-sm font-semibold">
            Comercios que más deben
          </h2>
          {accounts.topDebtors.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-ink-secondary">Nadie debe nada.</p>
          ) : (
            <ul className="divide-y divide-slate-100 px-5">
              {accounts.topDebtors.map(({ code, name, balanceCop }) => (
                <li className="flex items-center justify-between gap-3 py-2.5 text-xs" key={code}>
                  <Link
                    className="truncate font-medium hover:underline"
                    href={panelHref('/facturacion', { mes, comercio: code })}
                  >
                    {name}
                  </Link>
                  <span className="font-semibold tabular-nums">{formatCop(balanceCop)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
