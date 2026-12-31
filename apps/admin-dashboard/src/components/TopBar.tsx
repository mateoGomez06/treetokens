'use client';

import { FlaskConical } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { panelHref, readParams } from '@/lib/panel-url';

import { StageBadge } from './StageBadge';

interface TopBarProps {
  /** Newest first. The first one is the current month. */
  readonly months: readonly { readonly key: string; readonly name: string }[];
}

const TOGGLE_STYLE = 'rounded-full px-3 py-1 text-xs transition-colors';

export function TopBar({ months }: TopBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { mes, ambiente, estado, comercio } = readParams(Object.fromEntries(useSearchParams()));

  // An order has its own page: the month and the kind of orders do not apply to it.
  // Accounts have a month, but no test orders: those are never charged.
  const hasOrders = pathname === '/' || pathname === '/compensaciones';
  const hasMonth = hasOrders || pathname === '/facturacion';
  const isTest = ambiente === 'prueba';
  const realHref = panelHref(pathname, { mes, estado, comercio });
  const testHref = panelHref(pathname, { mes, estado, comercio, ambiente: 'prueba' });
  const selectedMonth = months.some(({ key }) => key === mes) ? mes : months[0]?.key;

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200/60 bg-canvas/85 px-6 backdrop-blur-xl">
        <StageBadge />
        {hasMonth && (
          <div className="flex items-center gap-2">
            {hasOrders && (
              <div
                aria-label="Tipo de órdenes"
                className="flex items-center rounded-full bg-surface-pill p-0.5"
                role="group"
              >
                <Link
                  aria-current={isTest ? undefined : 'true'}
                  className={`${TOGGLE_STYLE} ${isTest ? 'text-ink-secondary hover:text-ink' : 'bg-white font-semibold shadow-pill'}`}
                  href={realHref}
                >
                  Reales
                </Link>
                <Link
                  aria-current={isTest ? 'true' : undefined}
                  className={`${TOGGLE_STYLE} ${isTest ? 'bg-amber-soft font-semibold text-amber-ink shadow-pill' : 'text-ink-secondary hover:text-ink'}`}
                  href={testHref}
                >
                  Pruebas
                </Link>
              </div>
            )}
            <select
              aria-label="Mes"
              className="h-8 rounded-full border border-slate-200/80 bg-white px-3 text-xs font-medium shadow-pill"
              onChange={(event) =>
                router.push(
                  panelHref(pathname, { mes: event.target.value, ambiente, estado, comercio }),
                )
              }
              value={selectedMonth}
            >
              {months.map(({ key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
      </header>
      {hasOrders && isTest && (
        <p className="flex items-center gap-2 border-b border-amber-200/80 bg-amber-50 px-6 py-2 text-xs text-amber-950">
          <FlaskConical aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            <strong>Órdenes de prueba de los comercios.</strong> No compran bonos ni se cobran.
          </span>
        </p>
      )}
    </>
  );
}
