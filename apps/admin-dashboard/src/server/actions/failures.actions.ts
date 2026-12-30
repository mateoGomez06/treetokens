'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';

import type { PurchaseAnswer, WorkerRejection } from '../application/ports/worker-client';
import type { BulkReprocessResult } from '../application/use-cases/reprocess-failures.use-case';
import { getContainer } from '../container';
import { requirePermission } from '../session';

export interface FailureActionState {
  readonly kind: 'IDLE' | 'DONE' | 'ERROR';
  readonly message: string;
}

const RETURNED = 'La orden volvió al proceso. En un minuto verás el resultado en Compensaciones.';
const ALREADY_RESOLVED = 'Otra persona ya lo resolvió.';
const UNAVAILABLE = 'No pudimos conectar con el sistema. Intenta de nuevo en un momento.';
const NO_ANSWER =
  'El servicio que procesa las órdenes no responde. No se confirmó ningún cambio: espera un momento y mira cómo quedó antes de repetir.';

const REJECTION_TEXTS: Readonly<Record<WorkerRejection, string>> = {
  INVALID_REQUEST: 'Revisa los datos.',
  OPERATOR_NOT_AUTHORIZED: 'Tu cuenta no puede hacer esto.',
  EVENT_NOT_FOUND: 'Este error ya no existe.',
  ALREADY_RESOLVED,
  EVENT_WITHOUT_ORDER: 'Este error no tiene una orden: solo se puede cerrar.',
  NOT_IN_CONTINGENCY: 'La orden ya no tiene error.',
  OUTCOME_REQUIRED: 'No se sabe si se compró. Revísala en ClimateTrade y responde.',
  OUTCOME_NOT_EXPECTED: 'La compra de esta orden no está en duda.',
  PURCHASE_ALREADY_USED: 'Esa referencia ya es de otra orden. Revísala en ClimateTrade.',
};

const FailureIdSchema = z.uuid({ error: 'Revisa los datos.' });

const AnswerSchema = z.discriminatedUnion(
  'comprada',
  [
    z.strictObject({ comprada: z.literal('no') }),
    z.strictObject({
      comprada: z.literal('si'),
      referencia: z
        .string()
        .trim()
        .min(1, 'Escribe la referencia de la compra.')
        .max(100, 'La referencia es demasiado larga.'),
      costo: z
        .string()
        .trim()
        .regex(/^\d{1,8}([.,]\d{1,10})?$/, 'Escribe el costo solo con números, por ejemplo 0,05.'),
      moneda: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{3}$/, 'Escribe la moneda con 3 letras, por ejemplo USD.'),
      certificado: z
        .string()
        .trim()
        .max(2000, 'El enlace del certificado es demasiado largo.')
        .refine(
          (value) => value === '' || (URL.canParse(value) && value.startsWith('https://')),
          'El enlace del certificado debe empezar por https://',
        ),
    }),
  ],
  { error: 'Responde si la compra aparece en ClimateTrade.' },
);

const NoteSchema = z
  .string({ error: 'Escribe el motivo.' })
  .trim()
  .min(10, 'Escribe el motivo con al menos 10 caracteres.')
  .max(500, 'El motivo es demasiado largo: usa menos de 500 caracteres.');

function done(message: string): FailureActionState {
  return { kind: 'DONE', message };
}

function failed(message: string): FailureActionState {
  return { kind: 'ERROR', message };
}

function invalid(error: z.ZodError): FailureActionState {
  return failed(error.issues[0]?.message ?? 'Revisa los datos.');
}

function unavailable(task: string, error: unknown): FailureActionState {
  console.error(`${task}:`, error instanceof Error ? error.message : 'error desconocido');
  return failed(UNAVAILABLE);
}

function toAnswer(input: z.infer<typeof AnswerSchema>): PurchaseAnswer {
  return input.comprada === 'no'
    ? { kind: 'NOT_PURCHASED' }
    : {
        kind: 'PURCHASED',
        txId: input.referencia,
        costAmount: Number(input.costo.replace(',', '.')),
        costCurrency: input.moneda,
        certificateUrl: input.certificado === '' ? null : input.certificado,
      };
}

/** The purchase is only answered when it is in doubt. The worker decides whether it was needed. */
export async function reprocessDlqEvent(form: FormData): Promise<FailureActionState> {
  const staff = await requirePermission('failures.resolve');

  const { evento, ...rest } = Object.fromEntries(form);
  const failureId = FailureIdSchema.safeParse(evento);
  if (!failureId.success) {
    return invalid(failureId.error);
  }
  const answer = Object.keys(rest).length === 0 ? null : AnswerSchema.safeParse(rest);
  if (answer?.success === false) {
    return invalid(answer.error);
  }

  try {
    const result = await getContainer().reprocessFailures.one({
      failureId: failureId.data,
      operatorEmail: staff.email,
      answer: answer === null ? null : toAnswer(answer.data),
    });
    refresh();
    switch (result.kind) {
      case 'REPROCESSED':
        return done(RETURNED);
      case 'REJECTED':
        return failed(REJECTION_TEXTS[result.reason]);
      case 'NO_ANSWER':
        return failed(NO_ANSWER);
    }
  } catch (error: unknown) {
    return unavailable('Falló el reintento de una orden', error);
  }
}

function countOrders(count: number, one: string, many: string): string {
  return count === 1 ? `1 orden ${one}` : `${count} órdenes ${many}`;
}

function describeBulk(result: BulkReprocessResult): string {
  const { returned, uncertain, remaining } = result;
  const parts = [
    returned === 0
      ? 'Ninguna orden volvió al proceso'
      : countOrders(returned, 'volvió al proceso', 'volvieron al proceso'),
  ];
  if (result.failed > 0) {
    parts.push(countOrders(result.failed, 'no se pudo devolver', 'no se pudieron devolver'));
  }
  if (remaining > 0) {
    parts.push(countOrders(remaining, 'sigue pendiente', 'siguen pendientes'));
  }
  if (uncertain > 0) {
    const task = 'que revises su compra en ClimateTrade';
    parts.push(countOrders(uncertain, `espera ${task}`, `esperan ${task}`));
  }
  return `${parts.join('. ')}.`;
}

export async function reprocessPending(): Promise<FailureActionState> {
  const staff = await requirePermission('failures.resolve');
  try {
    const result = await getContainer().reprocessFailures.allPending(staff.email);
    refresh();
    return result.failed === 0 ? done(describeBulk(result)) : failed(describeBulk(result));
  } catch (error: unknown) {
    return unavailable('Falló el reintento de las órdenes pendientes', error);
  }
}

export async function closeDlqEvent(form: FormData): Promise<FailureActionState> {
  const staff = await requirePermission('failures.resolve');

  const failureId = FailureIdSchema.safeParse(form.get('evento'));
  if (!failureId.success) {
    return invalid(failureId.error);
  }
  const note = NoteSchema.safeParse(form.get('motivo'));
  if (!note.success) {
    return invalid(note.error);
  }

  try {
    const isClosed = await getContainer().failures.close({
      failureId: failureId.data,
      userId: staff.userId,
      note: note.data,
    });
    refresh();
    return isClosed ? done('El error quedó cerrado con tu motivo.') : failed(ALREADY_RESOLVED);
  } catch (error: unknown) {
    return unavailable('Falló el cierre de un error', error);
  }
}
