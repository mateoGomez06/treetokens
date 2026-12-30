'use client';

import { type FormEvent, type ReactNode, startTransition, useActionState, useState } from 'react';

import {
  closeDlqEvent,
  type FailureActionState,
  reprocessDlqEvent,
} from '@/server/actions/failures.actions';
import type { FailureAction } from '@/server/domain/failure-state';

import { FormError, SubmitButton, TextField } from './FormControls';

const IDLE: FailureActionState = { kind: 'IDLE', message: '' };

const CARD = 'rounded-[20px] border border-slate-200/70 bg-surface p-5 shadow-card';

async function resolve(_previous: FailureActionState, form: FormData): Promise<FailureActionState> {
  return form.has('motivo') ? closeDlqEvent(form) : reprocessDlqEvent(form);
}

interface FailureResolverProps {
  readonly failureId: string;
  /** Null once resolved: the page itself says who did it and when. */
  readonly action: FailureAction | null;
  /** Data to find the purchase in ClimateTrade. */
  readonly purchaseClues: ReactNode;
}

export function FailureResolver({ failureId, action, purchaseClues }: FailureResolverProps) {
  const [state, dispatch, pending] = useActionState(resolve, IDLE);

  /** Sent by hand because React empties a form after its action, even when there is an error. */
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => dispatch(form));
  }

  return (
    <div className="space-y-4">
      {state.kind === 'ERROR' && <FormError>{state.message}</FormError>}

      {action === 'RETRY' && (
        <form className={`${CARD} flex items-center justify-between gap-6`} onSubmit={submit}>
          <input name="evento" type="hidden" value={failureId} />
          <div>
            <h2 className="font-headline text-sm font-semibold">Reintentar la orden</h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Sigue desde el paso que falló. No repite compras, cobros ni correos ya hechos.
            </p>
          </div>
          <div className="w-44 shrink-0">
            <SubmitButton pending={pending}>{pending ? 'Enviando…' : 'Reintentar'}</SubmitButton>
          </div>
        </form>
      )}

      {action === 'CONFIRM_PURCHASE' && (
        <PurchaseForm failureId={failureId} onSubmit={submit} pending={pending}>
          {purchaseClues}
        </PurchaseForm>
      )}

      {action !== null && (
        <details className={CARD} open={action === 'CLOSE'}>
          <summary className="cursor-pointer font-headline text-sm font-semibold">
            Cerrar sin reintentar
          </summary>
          <form className="mt-3 space-y-3" onSubmit={submit}>
            <input name="evento" type="hidden" value={failureId} />
            <p className="text-sm text-ink-secondary">
              {action === 'CLOSE'
                ? 'Aquí no hay nada que reintentar. Escribe el motivo y ciérralo.'
                : 'La orden se queda como está y el comprador no recibirá su certificado. No se puede deshacer.'}
            </p>
            <div>
              <label
                className="mb-1.5 block text-xs font-semibold text-ink-secondary"
                htmlFor="motivo"
              >
                Motivo
              </label>
              <textarea
                className="w-full rounded-xl border border-slate-300 bg-canvas px-3.5 py-2.5 text-sm focus:border-forest focus:bg-white focus:outline-none focus:ring-2 focus:ring-mint-soft"
                id="motivo"
                maxLength={500}
                minLength={10}
                name="motivo"
                required
                rows={3}
              />
            </div>
            <button
              className="h-10 rounded-full border border-slate-300 bg-white px-5 text-sm font-semibold transition-colors hover:bg-surface-hover disabled:opacity-60"
              disabled={pending}
              type="submit"
            >
              {pending ? 'Enviando…' : 'Cerrar con este motivo'}
            </button>
          </form>
        </details>
      )}
    </div>
  );
}

interface PurchaseFormProps {
  readonly failureId: string;
  readonly pending: boolean;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly children: ReactNode;
}

const ANSWERS = [
  { value: 'si', label: 'Sí, está comprada', note: 'Se anota esa compra y se cobra al comercio.' },
  { value: 'no', label: 'No, no aparece', note: 'El sistema la compra de nuevo.' },
] as const;

function PurchaseForm({ failureId, pending, onSubmit, children }: PurchaseFormProps) {
  const [answer, setAnswer] = useState<(typeof ANSWERS)[number]['value'] | null>(null);

  return (
    <form className={`${CARD} space-y-4`} onSubmit={onSubmit}>
      <div>
        <input name="evento" type="hidden" value={failureId} />
        <h2 className="font-headline text-sm font-semibold">Falta confirmar la compra</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          ClimateTrade no contestó y no se sabe si el bono se compró. Entra a ClimateTrade, busca
          esta compra y responde.
        </p>
      </div>
      {children}

      <fieldset>
        <legend className="mb-2 text-xs font-semibold text-ink-secondary">
          ¿La compra aparece en ClimateTrade?
        </legend>
        <div className="grid grid-cols-2 gap-3">
          {ANSWERS.map(({ value, label, note }) => (
            <label
              className={`flex cursor-pointer gap-3 rounded-xl border p-3.5 text-sm transition-colors ${
                answer === value ? 'border-forest bg-mint' : 'border-slate-300 hover:bg-canvas'
              }`}
              key={value}
            >
              <input
                checked={answer === value}
                className="mt-0.5 accent-forest"
                name="comprada"
                onChange={() => setAnswer(value)}
                required
                type="radio"
                value={value}
              />
              <span>
                <span className="font-semibold">{label}</span>
                <span className="block text-xs text-ink-secondary">{note}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {answer === 'si' && (
        <div className="grid grid-cols-2 gap-3">
          <TextField id="referencia" label="Referencia de la compra" maxLength={100} required />
          <TextField
            id="certificado"
            label="Enlace del certificado (opcional)"
            maxLength={2000}
            placeholder="https://"
            type="url"
          />
          <TextField
            hint="Lo que cobró ClimateTrade. Ejemplo: 0,05"
            id="costo"
            inputMode="decimal"
            label="Costo"
            maxLength={20}
            required
          />
          <TextField defaultValue="USD" id="moneda" label="Moneda" maxLength={3} required />
        </div>
      )}

      <div className="w-56">
        <SubmitButton pending={pending || answer === null}>
          {pending ? 'Enviando…' : 'Guardar respuesta'}
        </SubmitButton>
      </div>
    </form>
  );
}
