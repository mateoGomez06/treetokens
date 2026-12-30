'use client';

import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useActionState } from 'react';

import { formatDateTime, formatInt } from '@/lib/format';
import { panelHref, type PanelParams } from '@/lib/panel-url';
import {
  type FailureActionState,
  reprocessDlqEvent,
  reprocessPending,
} from '@/server/actions/failures.actions';
import type { FailureSummary } from '@/server/application/ports/failure.repository';

import { FormError, FormNotice } from './FormControls';

const IDLE: FailureActionState = { kind: 'IDLE', message: '' };

const ROW_BUTTON =
  'relative z-10 inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-semibold transition-opacity';

/** A row sends its own id. The button for all of them sends an empty form. */
async function retry(_previous: FailureActionState, form: FormData): Promise<FailureActionState> {
  return form.has('evento') ? reprocessDlqEvent(form) : reprocessPending();
}

interface FailureBoardProps {
  readonly failures: readonly FailureSummary[];
  readonly retryableCount: number;
  readonly params: PanelParams;
  readonly emptyText: string;
  readonly tabs: ReactNode;
  readonly pageLinks: ReactNode;
}

/** One state for the whole list: the result stays visible after its row leaves the list. */
export function FailureBoard(props: FailureBoardProps) {
  const { failures, retryableCount, params, emptyText, tabs, pageLinks } = props;
  const [state, action, pending] = useActionState(retry, IDLE);

  return (
    <>
      <div className="flex min-h-9 items-center justify-between gap-3">
        {tabs}
        {retryableCount > 0 && (
          <form action={action}>
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-obsidian px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              disabled={pending}
              type="submit"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-3.5 w-3.5 ${pending ? 'animate-spin' : ''}`}
              />
              {pending ? 'Reintentando…' : `Reintentar todas (${formatInt(retryableCount)})`}
            </button>
          </form>
        )}
      </div>

      {state.kind === 'DONE' && <FormNotice>{state.message}</FormNotice>}
      {state.kind === 'ERROR' && <FormError>{state.message}</FormError>}

      <section className="overflow-hidden rounded-[20px] border border-slate-200/70 bg-surface shadow-card">
        {failures.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-secondary">{emptyText}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="studio-table w-full border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-[11px] font-semibold text-ink-secondary">
                  <th className="px-3.5 py-2.5" scope="col">Orden</th>
                  <th className="px-3 py-2.5" scope="col">Comprador</th>
                  <th className="px-3 py-2.5" scope="col">Qué pasó</th>
                  <th className="px-3 py-2.5" scope="col">Solución</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {failures.map((failure) => (
                  <tr className="relative transition-colors hover:bg-mint/50" key={failure.id}>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <Link
                        className="font-mono text-[12px] font-semibold after:absolute after:inset-0 hover:underline"
                        href={panelHref(`/contingencia/${failure.id}`, params)}
                      >
                        {failure.order?.externalOrderId ?? 'Aviso sin orden'}
                      </Link>
                      <p className="text-[11px] text-ink-secondary">
                        {failure.order !== null && `${failure.order.merchantName} · `}
                        {formatDateTime(failure.createdAt)}
                      </p>
                    </td>
                    <td className="px-3 py-2.5">
                      {failure.order === null ? (
                        <p className="text-ink-secondary">No se conoce</p>
                      ) : (
                        <>
                          <p className="font-medium">{failure.order.customerName}</p>
                          <p className="text-[11px] text-ink-secondary">
                            {failure.order.maskedEmail}
                          </p>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{failure.cause.text}</p>
                      <p className="text-[11px] text-ink-secondary">{failure.stepName}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <Solution action={action} failure={failure} pending={pending} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pageLinks}
      </section>
    </>
  );
}

interface SolutionProps {
  readonly failure: FailureSummary;
  readonly action: (form: FormData) => void;
  readonly pending: boolean;
}

/** Only a safe retry happens from the list. The other cases need the details, one click away. */
function Solution({ failure, action, pending }: SolutionProps) {
  switch (failure.action) {
    case 'RETRY':
      return (
        <form action={action}>
          <input name="evento" type="hidden" value={failure.id} />
          <button
            aria-label={`Reintentar ${failure.order?.externalOrderId ?? ''}`}
            className={`${ROW_BUTTON} bg-obsidian text-white hover:opacity-90 disabled:opacity-60`}
            disabled={pending}
            type="submit"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            Reintentar
          </button>
        </form>
      );
    case 'CONFIRM_PURCHASE':
      return <span className="font-semibold text-amber-ink">Revisar la compra</span>;
    case 'CLOSE':
      return <span className="font-semibold text-ink-secondary">Revisar y cerrar</span>;
    case null:
      return (
        <span className="text-ink-secondary">
          {failure.resolution?.kind === 'CLOSED' ? 'Cerrada con motivo' : 'Volvió al proceso'}
        </span>
      );
  }
}
