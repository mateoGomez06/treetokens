'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';

import { formatBalance, formatCop, formatDateTime } from '@/lib/format';

import { describeAuthor } from '../application/ledger-csv';
import type { NewAdjustment, NewPayment } from '../application/ports/ledger.repository';
import { getContainer } from '../container';
import { AMOUNT_ERROR, KIND_NAMES, LEDGER_SIDES, parsePesos } from '../domain/ledger';
import { requirePermission } from '../session';

export interface BillingActionState {
  readonly kind: 'DONE' | 'ERROR';
  readonly message: string;
}

const UNAVAILABLE =
  'No pudimos conectar con el sistema. Mira los movimientos antes de repetir: si no aparece, envíalo otra vez igual.';

const MOVEMENT_FIELDS = {
  comercio: z.uuid({ error: 'Elige el comercio.' }),
  valor: z.string({ error: AMOUNT_ERROR }).transform((text, context) => {
    const amount = parsePesos(text);
    if (amount === null) {
      context.addIssue({ code: 'custom', message: AMOUNT_ERROR });
      return z.NEVER;
    }
    return amount;
  }),
  /** Only when the person accepted to leave a balance in favor of the merchant. */
  aFavor: z.literal('si').optional(),
};

const PaymentSchema = z.strictObject({
  ...MOVEMENT_FIELDS,
  referencia: z
    .string({ error: 'Escribe la referencia del pago.' })
    .transform((text) => text.replace(/\s+/g, ' ').trim())
    .pipe(
      z
        .string()
        .min(1, 'Escribe la referencia del pago.')
        .max(100, 'La referencia es demasiado larga.')
        .regex(/^\P{Cc}*$/u, 'La referencia tiene caracteres que no se pueden guardar.'),
    ),
});

const AdjustmentSchema = z.strictObject({
  ...MOVEMENT_FIELDS,
  sentido: z.enum(LEDGER_SIDES, { error: 'Elige si el ajuste sube o baja la deuda.' }),
  motivo: z
    .string({ error: 'Escribe el motivo.' })
    .trim()
    .min(10, 'Escribe el motivo con al menos 10 caracteres.')
    .max(500, 'El motivo es demasiado largo: usa menos de 500 caracteres.')
    .regex(/^[^\0]*$/, 'El motivo tiene caracteres que no se pueden guardar.'),
  /** Created with the form, so sending it twice registers it once. */
  referencia: z.uuid({ error: 'Cierra el formulario y ábrelo de nuevo.' }),
});

function failed(message: string): BillingActionState {
  return { kind: 'ERROR', message };
}

function invalid(error: z.ZodError): BillingActionState {
  return failed(error.issues[0]?.message ?? 'Revisa los datos.');
}

async function register(movement: NewPayment | NewAdjustment): Promise<BillingActionState> {
  const name = KIND_NAMES[movement.kind];
  try {
    const result = await getContainer().ledger.register(movement);
    refresh();
    switch (result.kind) {
      case 'REGISTERED':
        return {
          kind: 'DONE',
          message: `${name} de ${formatCop(movement.amountCop)} registrado. Saldo de ${result.merchantName}: ${formatBalance(result.balanceCop)}.`,
        };
      case 'DUPLICATE_REFERENCE': {
        const { existing } = result;
        const what =
          existing.kind === 'PAYMENT'
            ? `La referencia ${existing.reference} ya está registrada`
            : 'Este ajuste ya está registrado';
        return failed(
          `${what} para ${existing.merchantName}: ${formatCop(existing.amountCop)}, el ${formatDateTime(existing.createdAt)}, por ${describeAuthor(existing)}. No se registró otra vez.`,
        );
      }
      case 'EXCEEDS_DEBT':
        return failed(
          `El saldo del comercio ahora es ${formatBalance(result.balanceCop)}, menos que este valor. Revísalo y confirma de nuevo.`,
        );
      case 'MERCHANT_NOT_FOUND':
        return failed('Ese comercio ya no existe.');
    }
  } catch (error: unknown) {
    console.error(
      'Falló el registro de un movimiento:',
      error instanceof Error ? error.message : 'error desconocido',
    );
    return failed(UNAVAILABLE);
  }
}

export async function registerPayment(form: FormData): Promise<BillingActionState> {
  const staff = await requirePermission('billing.pay');
  const input = PaymentSchema.safeParse(Object.fromEntries(form));
  if (!input.success) {
    return invalid(input.error);
  }
  const { comercio, valor, referencia, aFavor } = input.data;
  return register({
    kind: 'PAYMENT',
    merchantId: comercio,
    userId: staff.userId,
    amountCop: valor,
    reference: referencia,
    acceptsCredit: aFavor === 'si',
  });
}

export async function registerAdjustment(form: FormData): Promise<BillingActionState> {
  const staff = await requirePermission('billing.adjust');
  const input = AdjustmentSchema.safeParse(Object.fromEntries(form));
  if (!input.success) {
    return invalid(input.error);
  }
  const { comercio, valor, sentido, motivo, referencia, aFavor } = input.data;
  return register({
    kind: 'ADJUSTMENT',
    merchantId: comercio,
    userId: staff.userId,
    amountCop: valor,
    side: sentido,
    reason: motivo,
    reference: referencia,
    acceptsCredit: aFavor === 'si',
  });
}
