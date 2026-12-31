import type { Metadata } from 'next';
import Link from 'next/link';

import { StatusTabs } from '@/components/ListNavigation';
import { MerchantCreator } from '@/components/MerchantCreator';
import { MerchantStatusBadge } from '@/components/MerchantStatusBadge';
import { formatBalance, formatCop, formatInt } from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import { loadMerchantList } from '@/server/queries/merchants.query';

export const metadata: Metadata = { title: 'Comercios' };

const PATH = '/comercios';

const TABS = [
  { view: 'todos', label: 'Todos' },
  { view: 'activos', label: 'Activos' },
  { view: 'suspendidos', label: 'Suspendidos' },
] as const;

const EMPTY_TEXTS = {
  todos: 'Todavía no hay comercios.',
  activos: 'No hay comercios activos.',
  suspendidos: 'No hay comercios suspendidos.',
} as const;

export default async function MerchantsPage({ searchParams }: PageProps<'/comercios'>) {
  const params = readParams(await searchParams);
  const { view, counts, merchants, canManage } = await loadMerchantList(params);

  return (
    <>
      <h1 className="font-headline text-[22px] font-bold tracking-tight">Comercios</h1>
      {canManage && <MerchantCreator />}
      <StatusTabs
        params={params}
        path={PATH}
        tabs={TABS.map((tab) => ({
          estado: tab.view === 'todos' ? undefined : tab.view,
          label: `${tab.label} (${formatInt(counts[tab.view])})`,
          isActive: tab.view === view,
        }))}
      />
      <section className="overflow-hidden rounded-[20px] border border-slate-200/70 bg-surface shadow-card">
        {merchants.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-secondary">{EMPTY_TEXTS[view]}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="studio-table w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-[11px] font-semibold text-ink-secondary">
                  <th className="px-3.5 py-2.5" scope="col">Comercio</th>
                  <th className="px-3 py-2.5" scope="col">Contacto</th>
                  <th className="px-3 py-2.5 text-right" scope="col">Tarifa por bono</th>
                  <th className="px-3 py-2.5 text-right" scope="col">Saldo</th>
                  <th className="px-3 py-2.5" scope="col">Estado</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {merchants.map((merchant) => (
                  <tr className="relative transition-colors hover:bg-mint/50" key={merchant.id}>
                    <td className="px-3.5 py-2.5">
                      <Link
                        className="font-semibold after:absolute after:inset-0 hover:underline"
                        href={panelHref(`${PATH}/${merchant.id}`, params)}
                      >
                        {merchant.name}
                      </Link>
                      <p className="font-mono text-[11px] text-ink-secondary">{merchant.code}</p>
                    </td>
                    <td className="px-3 py-2.5">{merchant.contactEmail}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatCop(merchant.rateCop)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatBalance(merchant.balanceCop)}
                    </td>
                    <td className="px-3 py-2.5">
                      <MerchantStatusBadge status={merchant.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
