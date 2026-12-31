'use client';

import { useState } from 'react';

import { type MerchantActionState, setMerchantStatus } from '@/server/actions/merchants.actions';

import { FormError, FormNotice, SecondaryButton, SubmitButton } from './FormControls';
import { useServerAction } from './use-server-action';

const NO_ANSWER: MerchantActionState = {
  kind: 'ERROR',
  message: 'No recibimos respuesta. Recarga la página y mira el estado antes de repetir.',
};

interface MerchantStatusControlProps {
  readonly merchantId: string;
  readonly status: 'ACTIVE' | 'SUSPENDED';
}

/** Suspending stops the sales of a shop, so it is asked twice. Reactivating is not. */
export function MerchantStatusControl({ merchantId, status }: MerchantStatusControlProps) {
  const [isAsking, setIsAsking] = useState(false);
  const [answer, setAnswer] = useState<MerchantActionState | null>(null);
  const { pending, send } = useServerAction({
    action: setMerchantStatus,
    noAnswer: NO_ANSWER,
    onAnswer: (result) => {
      setAnswer(result);
      setIsAsking(false);
    },
  });
  const isActive = status === 'ACTIVE';

  return (
    <section
      aria-label="Estado del comercio"
      className="space-y-3 rounded-[20px] border border-slate-200/70 bg-surface p-5 shadow-card"
    >
      <h2 className="font-headline text-sm font-semibold">
        {isActive ? 'Suspender el comercio' : 'Reactivar el comercio'}
      </h2>
      {answer?.kind === 'DONE' && <FormNotice>{answer.message}</FormNotice>}
      {answer?.kind === 'ERROR' && <FormError>{answer.message}</FormError>}
      <p className="text-sm text-ink-secondary">
        {isActive
          ? 'Sus órdenes nuevas se rechazan desde ese momento. Las que ya se recibieron se terminan de procesar.'
          : 'Está suspendido: sus órdenes nuevas se rechazan. Al reactivarlo vuelve a vender con las mismas llaves.'}
      </p>
      {isActive && !isAsking ? (
        <SecondaryButton
          onClick={() => {
            setAnswer(null);
            setIsAsking(true);
          }}
        >
          Suspender
        </SecondaryButton>
      ) : (
        <form
          className="flex gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            send(new FormData(event.currentTarget));
          }}
        >
          <input name="comercio" type="hidden" value={merchantId} />
          <input name="estadoVisto" type="hidden" value={status} />
          <div className="w-44">
            <SubmitButton pending={pending}>
              {pending ? 'Guardando…' : isActive ? 'Sí, suspender' : 'Reactivar'}
            </SubmitButton>
          </div>
          {isActive && (
            <SecondaryButton disabled={pending} onClick={() => setIsAsking(false)}>
              Cancelar
            </SecondaryButton>
          )}
        </form>
      )}
    </section>
  );
}
