'use client';

import { type ReactNode, useState } from 'react';

import { type MerchantActionState, updateMerchant } from '@/server/actions/merchants.actions';

import { FormError, FormNotice, SecondaryButton, SubmitButton } from './FormControls';
import { MerchantFields } from './MerchantFields';
import { useServerAction } from './use-server-action';

const NO_ANSWER: MerchantActionState = {
  kind: 'ERROR',
  message: 'No recibimos respuesta. Cierra el formulario y mira si los datos cambiaron.',
};

interface EditableMerchant {
  readonly id: string;
  readonly name: string;
  readonly contactEmail: string;
  readonly rateCop: number;
}

interface MerchantEditorProps {
  readonly merchant: EditableMerchant;
  /** The current data, always up to date. */
  readonly children: ReactNode;
}

export function MerchantEditor({ merchant, children }: MerchantEditorProps) {
  /**
   * What the person saw when the form opened. The page refreshes on its own, and comparing
   * with the refreshed values would overwrite the change of another person without a warning.
   */
  const [seen, setSeen] = useState<EditableMerchant | null>(null);
  const [answer, setAnswer] = useState<MerchantActionState | null>(null);
  const { pending, send } = useServerAction({
    action: updateMerchant,
    noAnswer: NO_ANSWER,
    onAnswer: (result) => {
      setAnswer(result);
      if (result.kind === 'DONE') {
        setSeen(null);
      }
    },
  });

  if (seen === null) {
    return (
      <div className="space-y-3">
        {answer?.kind === 'DONE' && <FormNotice>{answer.message}</FormNotice>}
        {children}
        <SecondaryButton
          onClick={() => {
            setAnswer(null);
            setSeen(merchant);
          }}
        >
          Editar datos
        </SecondaryButton>
      </div>
    );
  }
  return (
    <form
      aria-label="Editar datos"
      className="space-y-4 rounded-[20px] border border-slate-200/70 bg-surface p-5 shadow-card"
      onSubmit={(event) => {
        event.preventDefault();
        send(new FormData(event.currentTarget));
      }}
    >
      <h2 className="font-headline text-sm font-semibold">Editar datos</h2>
      {answer?.kind === 'ERROR' && <FormError>{answer.message}</FormError>}
      <input name="comercio" type="hidden" value={seen.id} />
      <input name="nombreVisto" type="hidden" value={seen.name} />
      <input name="correoVisto" type="hidden" value={seen.contactEmail} />
      <input name="tarifaVista" type="hidden" value={seen.rateCop} />
      <MerchantFields defaults={seen} />
      <div className="flex gap-3">
        <div className="w-44">
          <SubmitButton pending={pending}>{pending ? 'Guardando…' : 'Guardar'}</SubmitButton>
        </div>
        <SecondaryButton
          disabled={pending}
          onClick={() => {
            setAnswer(null);
            setSeen(null);
          }}
        >
          Cerrar
        </SecondaryButton>
      </div>
    </form>
  );
}
