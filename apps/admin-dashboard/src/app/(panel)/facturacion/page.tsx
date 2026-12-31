import { AlertTriangle, Download } from 'lucide-react';
import type { Metadata } from 'next';

import { BillingForms } from '@/components/BillingForms';
import { PageLinks } from '@/components/ListNavigation';
import { MerchantFilter } from '@/components/MerchantFilter';
import { MovementsTable } from '@/components/MovementsTable';
import { StatementTable } from '@/components/StatementTable';
import { formatCop } from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import { loadBilling } from '@/server/queries/billing.query';

export const metadata: Metadata = { title: 'Facturación' };

const PATH = '/facturacion';

const CARD = 'overflow-hidden rounded-[20px] border border-slate-200/70 bg-surface shadow-card';
const CARD_HEADER = 'flex items-center justify-between border-b border-slate-200/70 px-5 py-3.5';

export default async function BillingPage({ searchParams }: PageProps<'/facturacion'>) {
  const params = readParams(await searchParams);
  const billing = await loadBilling(params);
  const { monthKey, monthName, merchantCode, accounts, statements, page } = billing;
  const unbalanced = statements.filter(({ discrepancyCop }) => discrepancyCop !== 0);
  const exportHref = panelHref('/api/facturacion/export', {
    mes: monthKey,
    comercio: merchantCode ?? undefined,
  });

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-headline text-[22px] font-bold tracking-tight">
          Facturación de {monthName}
        </h1>
        <MerchantFilter
          merchants={accounts.map(({ code, name }) => ({ code, name }))}
          params={params}
        />
      </div>

      {unbalanced.map(({ code, name, discrepancyCop }) => (
        <p
          className="flex gap-3 rounded-[20px] border border-rose-200 bg-rose-50 p-5 text-sm text-danger-ink"
          key={code}
          role="alert"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>El saldo de {name} no coincide con sus movimientos.</strong> Hay una diferencia
            de {formatCop(discrepancyCop)}. Avisa al equipo técnico antes de cobrarle.
          </span>
        </p>
      ))}

      <BillingForms
        accounts={accounts.map(({ merchantId, name, balanceCop }) => ({
          merchantId,
          name,
          balanceCop,
        }))}
        canAdjust={billing.canAdjust}
        initialMerchantId={merchantCode === null ? null : (statements[0]?.merchantId ?? null)}
      />

      <section aria-label="Estado de cuenta" className={CARD}>
        <div className={CARD_HEADER}>
          <h2 className="font-headline text-sm font-semibold">Estado de cuenta</h2>
        </div>
        <StatementTable statements={statements} />
      </section>

      <section aria-label="Movimientos" className={CARD}>
        <div className={CARD_HEADER}>
          <h2 className="font-headline text-sm font-semibold">Movimientos</h2>
          {/* A plain link: `Link` would prepare the file before anyone asks for it. */}
          <a
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:underline"
            href={exportHref}
          >
            <Download aria-hidden="true" className="h-3.5 w-3.5" />
            Descargar para Excel
          </a>
        </div>
        <MovementsTable emptyText={`No hay movimientos en ${monthName}.`} entries={page.entries} />
        <PageLinks
          isFirstPage={billing.isFirstPage}
          next={page.next}
          params={params}
          path={PATH}
        />
      </section>
    </>
  );
}
