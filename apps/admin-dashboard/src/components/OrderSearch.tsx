'use client';

import { Search, X } from 'lucide-react';
import { type ReactNode, useActionState, useState } from 'react';

import type { PanelParams } from '@/lib/panel-url';
import { searchOrders, type SearchState } from '@/server/actions/orders.actions';

import { FormError } from './FormControls';
import { OrdersTable } from './OrdersTable';

const NO_SEARCH: SearchState = { orders: null, hasMore: false, text: '', error: null };

interface OrderSearchProps {
  readonly params: PanelParams;
  /** The usual list. It gives way to the results while there is a search. */
  readonly children: ReactNode;
}

export function OrderSearch({ params, children }: OrderSearchProps) {
  const [state, action, pending] = useActionState(searchOrders, NO_SEARCH);
  const [dismissed, setDismissed] = useState<SearchState | null>(null);
  const isShowingResults = state.orders !== null && state !== dismissed;

  return (
    <div className="space-y-4">
      <form action={action} className="flex items-center gap-2" role="search">
        <div className="relative w-full max-w-lg">
          <Search
            aria-hidden="true"
            className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
          />
          <input
            aria-label="Buscar una orden"
            className="h-10 w-full rounded-full border border-slate-300 bg-white pl-10 pr-4 text-sm focus:border-forest focus:outline-none focus:ring-2 focus:ring-mint-soft"
            defaultValue={state.text}
            maxLength={255}
            name="texto"
            placeholder="Número de orden, correo completo o referencia de compra"
            required
            type="search"
          />
        </div>
        <button
          className="h-10 rounded-full bg-obsidian px-5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? 'Buscando…' : 'Buscar'}
        </button>
      </form>
      {state.error !== null && <FormError>{state.error}</FormError>}

      {isShowingResults ? (
        <section
          aria-label="Resultados de la búsqueda"
          className="overflow-hidden rounded-[20px] border border-slate-200/70 bg-surface shadow-card"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-5 py-3">
            <p className="text-sm" role="status">
              Resultados para <strong className="break-all">{state.text}</strong> en todos los meses
              {state.hasMore && '. Se muestran los 50 más recientes: escribe más para afinar'}
            </p>
            <button
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-forest hover:underline"
              onClick={() => setDismissed(state)}
              type="button"
            >
              <X aria-hidden="true" className="h-3.5 w-3.5" />
              Quitar búsqueda
            </button>
          </div>
          <OrdersTable
            emptyText="No hay órdenes con ese dato. Escribe el correo completo o el comienzo del número."
            orders={state.orders ?? []}
            params={params}
          />
        </section>
      ) : (
        children
      )}
    </div>
  );
}
