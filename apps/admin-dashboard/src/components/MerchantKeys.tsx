'use client';

import { useState } from 'react';

import { formatDateTime } from '@/lib/format';
import { type CredentialsState, renewApiKey } from '@/server/actions/merchants.actions';
import type { MerchantKey } from '@/server/application/ports/merchant.repository';

import { CredentialsCard } from './CredentialsCard';
import { FormError, SecondaryButton, SubmitButton } from './FormControls';
import { useServerAction } from './use-server-action';

const NO_ANSWER: CredentialsState = {
  kind: 'ERROR',
  message:
    'No recibimos respuesta y no sabemos si la llave se renovó. Recarga la página: si hay una nueva, renuévala otra vez para ver su secreto.',
};

const KINDS = [
  { type: 'real', isTest: false, title: 'Llave real', note: 'Compra bonos y se cobra.' },
  { type: 'prueba', isTest: true, title: 'Llave de prueba', note: 'No compra bonos ni se cobra.' },
] as const;

const PREVIOUS_OPTIONS = [
  { value: '24h', label: 'Sirve 24 horas más', note: 'La tienda cambia su llave sin dejar de vender.' },
  {
    value: 'anular',
    label: 'Se anula ahora',
    note: 'Úsalo si la llave se filtró. La tienda deja de vender hasta poner la nueva.',
  },
] as const;

type Kind = (typeof KINDS)[number];

interface MerchantKeysProps {
  readonly merchantId: string;
  /** Only the ones that work, newest first. */
  readonly keys: readonly MerchantKey[];
  readonly canManage: boolean;
}

/** One answer for both kinds, so the new secret stays visible after the list refreshes. */
export function MerchantKeys({ merchantId, keys, canManage }: MerchantKeysProps) {
  /** The key seen when the person decided to renew it: another one may appear meanwhile. */
  const [renewing, setRenewing] = useState<{ kind: Kind; seenKeyId: string } | null>(null);
  const [answer, setAnswer] = useState<CredentialsState | null>(null);
  const { pending, send } = useServerAction({
    action: renewApiKey,
    noAnswer: NO_ANSWER,
    onAnswer: (result) => {
      setAnswer(result);
      setRenewing(null);
    },
  });

  return (
    <section aria-label="Llaves" className="space-y-4">
      {answer?.kind === 'ISSUED' && (
        <CredentialsCard
          credentials={answer.credentials}
          onClose={() => setAnswer(null)}
          title="Esta es la llave nueva"
        />
      )}
      {answer?.kind === 'ERROR' && <FormError>{answer.message}</FormError>}

      <div className="grid grid-cols-2 items-start gap-4">
        {KINDS.map((kind) => {
          const ownKeys = keys.filter(({ isTest }) => isTest === kind.isTest);
          const seenKeyId = ownKeys[0]?.id ?? '';
          return (
            <section
              aria-label={kind.title}
              className="space-y-3 rounded-[20px] border border-slate-200/70 bg-surface p-5 shadow-card"
              key={kind.type}
            >
              <div>
                <h2 className="font-headline text-sm font-semibold">{kind.title}</h2>
                <p className="text-xs text-ink-secondary">{kind.note}</p>
              </div>
              {ownKeys.length === 0 && (
                <p className="text-sm text-ink-secondary">No tiene ninguna que funcione.</p>
              )}
              <ul className="space-y-2">
                {ownKeys.map(({ id, apiKey, createdAt, expiresAt }) => (
                  <li className="rounded-xl bg-canvas px-3 py-2" key={id}>
                    <code className="break-all font-mono text-xs">{apiKey}</code>
                    <p className="mt-1 text-[11px] text-ink-secondary">
                      {expiresAt === null ? (
                        `En uso desde el ${formatDateTime(createdAt)}`
                      ) : (
                        <span className="font-semibold text-amber-ink">
                          Deja de servir el {formatDateTime(expiresAt)}
                        </span>
                      )}
                    </p>
                  </li>
                ))}
              </ul>

              {canManage && renewing?.kind.type !== kind.type && (
                <SecondaryButton
                  disabled={pending}
                  onClick={() => {
                    setAnswer(null);
                    setRenewing({ kind, seenKeyId });
                  }}
                >
                  {seenKeyId === '' ? 'Crear llave' : 'Renovar'}
                </SecondaryButton>
              )}
              {renewing?.kind.type === kind.type && (
                <RenewForm
                  hasPrevious={renewing.seenKeyId !== ''}
                  onCancel={() => setRenewing(null)}
                  onSend={(form) => {
                    form.set('comercio', merchantId);
                    form.set('tipo', kind.type);
                    form.set('llaveVista', renewing.seenKeyId);
                    send(form);
                  }}
                  pending={pending}
                />
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}

interface RenewFormProps {
  readonly hasPrevious: boolean;
  readonly pending: boolean;
  readonly onSend: (form: FormData) => void;
  readonly onCancel: () => void;
}

function RenewForm({ hasPrevious, pending, onSend, onCancel }: RenewFormProps) {
  return (
    <form
      className="space-y-3 border-t border-slate-100 pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(new FormData(event.currentTarget));
      }}
    >
      {hasPrevious ? (
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-xs font-semibold text-ink-secondary">
            ¿Qué pasa con la llave anterior?
          </legend>
          {PREVIOUS_OPTIONS.map(({ value, label, note }) => (
            <label className="flex cursor-pointer gap-3 text-sm" key={value}>
              <input
                className="mt-0.5 accent-forest"
                defaultChecked={value === '24h'}
                name="anterior"
                type="radio"
                value={value}
              />
              <span>
                <span className="font-semibold">{label}</span>
                <span className="block text-xs text-ink-secondary">{note}</span>
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <input name="anterior" type="hidden" value="24h" />
      )}
      <div className="flex gap-3">
        <div className="w-44">
          <SubmitButton pending={pending}>
            {pending ? 'Creando…' : 'Crear llave nueva'}
          </SubmitButton>
        </div>
        <SecondaryButton disabled={pending} onClick={onCancel}>
          Cancelar
        </SecondaryButton>
      </div>
    </form>
  );
}
