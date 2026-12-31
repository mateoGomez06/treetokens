'use client';

import { type FormEvent, useState } from 'react';

import { formatBalance, formatCop } from '@/lib/format';
import {
  type BillingActionState,
  registerAdjustment,
  registerPayment,
} from '@/server/actions/billing.actions';
import {
  AMOUNT_ERROR,
  applyToBalance,
  exceedsDebt,
  type LedgerSide,
  parsePesos,
} from '@/server/domain/ledger';

import { DetailRow } from './DetailCard';
import { FormError, FormNotice, SecondaryButton, SubmitButton, TextField } from './FormControls';
import { useServerAction } from './use-server-action';

const CARD = 'rounded-[20px] border border-slate-200/70 bg-surface p-5 shadow-card';

const FIELD =
  'w-full rounded-xl border border-slate-300 bg-canvas px-3.5 text-sm focus:border-forest focus:bg-white focus:outline-none focus:ring-2 focus:ring-mint-soft';

const LABEL = 'mb-1.5 block text-xs font-semibold text-ink-secondary';

const NO_ANSWER: BillingActionState = {
  kind: 'ERROR',
  message:
    'No recibimos respuesta y no sabemos si quedó registrado. Mira los movimientos: si no aparece, envíalo otra vez igual. No se registrará dos veces.',
};

const SIDES: readonly { value: LedgerSide; label: string }[] = [
  { value: 'DEBIT', label: 'Sube la deuda' },
  { value: 'CREDIT', label: 'Baja la deuda' },
];

export interface BillingAccount {
  readonly merchantId: string;
  readonly name: string;
  readonly balanceCop: number;
}

/** What the person is writing. It survives an error, so nothing is typed twice. */
interface Draft {
  readonly kind: 'PAYMENT' | 'ADJUSTMENT';
  readonly merchantId: string;
  readonly amount: string;
  /** Typed for a payment. Generated for an adjustment, so sending it twice registers it once. */
  readonly reference: string;
  readonly side: LedgerSide | null;
  readonly reason: string;
}

interface BillingFormsProps {
  readonly accounts: readonly BillingAccount[];
  /** The merchant of the current filter, chosen from the start. */
  readonly initialMerchantId: string | null;
  readonly canAdjust: boolean;
}

export function BillingForms({ accounts, initialMerchantId, canAdjust }: BillingFormsProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [result, setResult] = useState<BillingActionState | null>(null);
  const { pending, send } = useServerAction({
    action: draft?.kind === 'ADJUSTMENT' ? registerAdjustment : registerPayment,
    noAnswer: NO_ANSWER,
    onAnswer: (answer) => {
      setResult(answer);
      setIsConfirming(false);
      if (answer.kind === 'DONE') {
        setDraft(null);
      }
    },
  });

  function open(kind: Draft['kind']): void {
    setResult(null);
    setIsConfirming(false);
    setDraft({
      kind,
      merchantId: initialMerchantId ?? '',
      amount: '',
      reference: kind === 'PAYMENT' ? '' : crypto.randomUUID(),
      side: kind === 'PAYMENT' ? 'CREDIT' : null,
      reason: '',
    });
  }

  function review(): void {
    const isValid = parsePesos(draft?.amount ?? '') !== null;
    setResult(isValid ? null : { kind: 'ERROR', message: AMOUNT_ERROR });
    setIsConfirming(isValid);
  }

  const account = accounts.find(({ merchantId }) => merchantId === draft?.merchantId);

  return (
    <>
      {draft === null && (
        <div className="flex gap-2">
          <button
            className="h-9 rounded-full bg-obsidian px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90"
            onClick={() => open('PAYMENT')}
            type="button"
          >
            Registrar pago
          </button>
          {canAdjust && (
            <button
              className="h-9 rounded-full border border-slate-300 bg-white px-4 text-xs font-semibold transition-colors hover:bg-surface-hover"
              onClick={() => open('ADJUSTMENT')}
              type="button"
            >
              Registrar ajuste
            </button>
          )}
        </div>
      )}

      {result?.kind === 'DONE' && <FormNotice>{result.message}</FormNotice>}
      {result?.kind === 'ERROR' && <FormError>{result.message}</FormError>}

      {draft !== null && !isConfirming && (
        <DraftForm
          accounts={accounts}
          draft={draft}
          onCancel={() => {
            setDraft(null);
            setResult(null);
          }}
          onChange={setDraft}
          onReview={review}
        />
      )}
      {draft !== null && isConfirming && account !== undefined && (
        <Confirmation
          account={account}
          draft={draft}
          onBack={() => setIsConfirming(false)}
          onSend={send}
          pending={pending}
        />
      )}
    </>
  );
}

interface DraftFormProps {
  readonly draft: Draft;
  readonly accounts: readonly BillingAccount[];
  readonly onChange: (draft: Draft) => void;
  readonly onReview: () => void;
  readonly onCancel: () => void;
}

function DraftForm({ draft, accounts, onChange, onReview, onCancel }: DraftFormProps) {
  const isPayment = draft.kind === 'PAYMENT';

  return (
    <form
      className={`${CARD} space-y-4`}
      onSubmit={(event) => {
        event.preventDefault();
        onReview();
      }}
    >
      <div>
        <h2 className="font-headline text-sm font-semibold">
          {isPayment ? 'Registrar un pago' : 'Registrar un ajuste'}
        </h2>
        <p className="mt-1 text-sm text-ink-secondary">
          {isPayment
            ? 'Anota aquí un pago que ya llegó al banco.'
            : 'Sirve para corregir un error. El movimiento original no se borra.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={LABEL} htmlFor="comercio-movimiento">
            Comercio que {isPayment ? 'pagó' : 'se ajusta'}
          </label>
          <select
            className={`${FIELD} h-11`}
            id="comercio-movimiento"
            onChange={(event) => onChange({ ...draft, merchantId: event.target.value })}
            required
            value={draft.merchantId}
          >
            <option value="">Elige un comercio</option>
            {accounts.map(({ merchantId, name, balanceCop }) => (
              <option key={merchantId} value={merchantId}>
                {name} ({formatBalance(balanceCop)})
              </option>
            ))}
          </select>
        </div>
        <TextField
          autoComplete="off"
          hint="Pesos enteros. Ejemplo: 60.000"
          id="valor"
          inputMode="numeric"
          label="Valor"
          maxLength={20}
          onChange={(event) => onChange({ ...draft, amount: event.target.value })}
          required
          value={draft.amount}
        />
      </div>

      {isPayment ? (
        <TextField
          autoComplete="off"
          hint="El número que aparece en el comprobante del banco."
          id="referencia"
          label="Referencia bancaria"
          maxLength={100}
          onChange={(event) => onChange({ ...draft, reference: event.target.value })}
          required
          value={draft.reference}
        />
      ) : (
        <>
          <fieldset>
            <legend className={LABEL}>¿Qué hace el ajuste?</legend>
            <div className="flex gap-5 text-sm">
              {SIDES.map(({ value, label }) => (
                <label className="flex cursor-pointer items-center gap-2" key={value}>
                  <input
                    checked={draft.side === value}
                    className="accent-forest"
                    name="sentido"
                    onChange={() => onChange({ ...draft, side: value })}
                    required
                    type="radio"
                    value={value}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label className={LABEL} htmlFor="motivo">
              Motivo
            </label>
            <textarea
              className={`${FIELD} py-2.5`}
              id="motivo"
              maxLength={500}
              minLength={10}
              onChange={(event) => onChange({ ...draft, reason: event.target.value })}
              required
              rows={2}
              value={draft.reason}
            />
          </div>
        </>
      )}

      <div className="flex gap-3">
        <div className="w-44">
          <SubmitButton pending={false}>Continuar</SubmitButton>
        </div>
        <SecondaryButton onClick={onCancel}>Cancelar</SecondaryButton>
      </div>
    </form>
  );
}

interface ConfirmationProps {
  readonly draft: Draft;
  readonly account: BillingAccount;
  readonly pending: boolean;
  readonly onSend: (form: FormData) => void;
  readonly onBack: () => void;
}

function Confirmation({ draft, account, pending, onSend, onBack }: ConfirmationProps) {
  const isPayment = draft.kind === 'PAYMENT';
  const side = draft.side ?? 'DEBIT';
  const amountCop = parsePesos(draft.amount) ?? 0;
  const balanceAfter = applyToBalance(account.balanceCop, side, amountCop);
  const isAboveDebt = exceedsDebt(account.balanceCop, side, amountCop);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    form.set('comercio', draft.merchantId);
    form.set('valor', draft.amount);
    form.set('referencia', draft.reference);
    if (!isPayment) {
      form.set('sentido', side);
      form.set('motivo', draft.reason);
    }
    onSend(form);
  }

  return (
    <form
      aria-label={isPayment ? 'Confirmar el pago' : 'Confirmar el ajuste'}
      className={`${CARD} space-y-4`}
      onSubmit={submit}
    >
      <div>
        <h2 className="font-headline text-sm font-semibold">
          {isPayment ? 'Confirma el pago' : 'Confirma el ajuste'}
        </h2>
        <p className="mt-1 text-sm text-ink-secondary">
          Después de registrarlo no se puede editar ni borrar.
        </p>
      </div>
      <dl className="divide-y divide-slate-200/70 rounded-xl bg-canvas px-4 py-1 text-sm">
        <DetailRow label="Comercio">{account.name}</DetailRow>
        <DetailRow label={side === 'CREDIT' ? 'Valor que baja la deuda' : 'Valor que sube la deuda'}>
          {formatCop(amountCop)}
        </DetailRow>
        {isPayment ? (
          <DetailRow label="Referencia">{draft.reference}</DetailRow>
        ) : (
          <DetailRow label="Motivo">{draft.reason}</DetailRow>
        )}
        <DetailRow label="Saldo de hoy">{formatBalance(account.balanceCop)}</DetailRow>
        <DetailRow label="Saldo después">{formatBalance(balanceAfter)}</DetailRow>
      </dl>

      {isAboveDebt && (
        <label className="flex cursor-pointer gap-3 rounded-xl bg-amber-soft p-3.5 text-sm text-amber-ink">
          <input
            className="mt-0.5 accent-forest"
            name="aFavor"
            required
            type="checkbox"
            value="si"
          />
          <span>
            El valor es mayor que la deuda. Quiero registrarlo así y dejar{' '}
            <strong>{formatBalance(balanceAfter)}</strong> del comercio.
          </span>
        </label>
      )}

      <div className="flex gap-3">
        <div className="w-44">
          <SubmitButton pending={pending}>
            {pending ? 'Registrando…' : isPayment ? 'Confirmar pago' : 'Confirmar ajuste'}
          </SubmitButton>
        </div>
        <SecondaryButton disabled={pending} onClick={onBack}>
          Volver a editar
        </SecondaryButton>
      </div>
    </form>
  );
}
