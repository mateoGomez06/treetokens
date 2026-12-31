'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';

import { type CredentialsState, createMerchant } from '@/server/actions/merchants.actions';

import { CredentialsCard } from './CredentialsCard';
import { FormError, SecondaryButton, SubmitButton, TextField } from './FormControls';
import { MerchantFields } from './MerchantFields';
import { useServerAction } from './use-server-action';

const NO_ANSWER: CredentialsState = {
  kind: 'ERROR',
  message:
    'No recibimos respuesta. Mira si el comercio ya aparece en la lista: si está, entra y renueva sus llaves.',
};

export function MerchantCreator() {
  const [isOpen, setIsOpen] = useState(false);
  const [answer, setAnswer] = useState<CredentialsState | null>(null);
  const { pending, send } = useServerAction({
    action: createMerchant,
    noAnswer: NO_ANSWER,
    onAnswer: setAnswer,
  });

  function close(): void {
    setIsOpen(false);
    setAnswer(null);
  }

  if (answer?.kind === 'ISSUED') {
    return (
      <CredentialsCard
        credentials={answer.credentials}
        onClose={close}
        title="El comercio ya puede enviar órdenes"
      />
    );
  }
  if (!isOpen) {
    return (
      <button
        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-obsidian px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90"
        onClick={() => setIsOpen(true)}
        type="button"
      >
        <Plus aria-hidden="true" className="h-3.5 w-3.5" />
        Crear comercio
      </button>
    );
  }
  return (
    <form
      aria-label="Crear comercio"
      className="space-y-4 rounded-[20px] border border-slate-200/70 bg-surface p-5 shadow-card"
      onSubmit={(event) => {
        event.preventDefault();
        send(new FormData(event.currentTarget));
      }}
    >
      <div>
        <h2 className="font-headline text-sm font-semibold">Crear comercio</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          Al guardarlo verás sus dos llaves, una real y una de prueba, con sus secretos.
        </p>
      </div>
      {answer?.kind === 'ERROR' && <FormError>{answer.message}</FormError>}
      <div className="grid grid-cols-2 gap-3">
        <TextField
          autoCapitalize="none"
          autoComplete="off"
          hint="No se puede cambiar después. Ejemplo: tienda-verde"
          id="codigo"
          label="Código"
          maxLength={50}
          required
          spellCheck={false}
        />
        <MerchantFields />
      </div>
      <div className="flex gap-3">
        <div className="w-44">
          <SubmitButton pending={pending}>{pending ? 'Creando…' : 'Crear comercio'}</SubmitButton>
        </div>
        <SecondaryButton disabled={pending} onClick={close}>
          Cancelar
        </SecondaryButton>
      </div>
    </form>
  );
}
