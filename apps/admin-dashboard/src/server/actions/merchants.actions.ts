'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';

import type { ApiCredential } from '../application/api-credential';
import { getContainer } from '../container';
import { parseRate, RATE_ERROR } from '../domain/merchant';
import { requirePermission } from '../session';

export interface MerchantActionState {
  readonly kind: 'DONE' | 'ERROR';
  readonly message: string;
}

/** The only answer that ever carries a secret. It is neither stored nor logged. */
export type CredentialsState =
  | { readonly kind: 'ISSUED'; readonly credentials: readonly ApiCredential[] }
  | { readonly kind: 'ERROR'; readonly message: string };

const UNAVAILABLE = 'No pudimos conectar con el sistema. Intenta de nuevo en un momento.';
const STALE_DATA =
  'Otra persona cambió estos datos mientras los tenías abiertos. No se guardó nada: ciérralo y revisa los actuales.';

/** For what a person cannot fix, because the screen fills it in on its own. */
const HIDDEN = { error: 'Revisa los datos.' } as const;

const RateSchema = z.string({ error: RATE_ERROR }).transform((text, context) => {
  const rate = parseRate(text);
  if (rate === null) {
    context.addIssue({ code: 'custom', message: RATE_ERROR });
    return z.NEVER;
  }
  return rate;
});

const DATA_FIELDS = {
  nombre: z
    .string({ error: 'Escribe el nombre del comercio.' })
    .trim()
    .min(1, 'Escribe el nombre del comercio.')
    .max(255, 'El nombre es demasiado largo.')
    .regex(/^\P{Cc}*$/u, 'El nombre tiene caracteres que no se pueden guardar.'),
  correo: z
    .string({ error: 'Escribe un correo válido.' })
    .trim()
    .max(255, 'El correo es demasiado largo.')
    .pipe(z.email({ error: 'Escribe un correo válido.' })),
  tarifa: RateSchema,
};

const CreateSchema = z.strictObject(
  {
    codigo: z
      .string({ error: 'Escribe el código.' })
      .trim()
      .toLowerCase()
      .min(3, 'El código necesita al menos 3 caracteres.')
      .max(50, 'El código es demasiado largo: usa máximo 50 caracteres.')
      .regex(
        /^[a-z0-9]+(-[a-z0-9]+)*$/,
        'El código solo puede tener letras sin tilde, números y guiones, por ejemplo tienda-verde.',
      ),
    ...DATA_FIELDS,
  },
  HIDDEN,
);

const MerchantIdSchema = z.uuid(HIDDEN);

const UpdateSchema = z.strictObject(
  {
    comercio: MerchantIdSchema,
    ...DATA_FIELDS,
    nombreVisto: z.string(HIDDEN),
    correoVisto: z.string(HIDDEN),
    tarifaVista: z.string(HIDDEN).regex(/^\d{1,15}$/, HIDDEN).transform(Number),
  },
  HIDDEN,
);

const StatusSchema = z.strictObject(
  {
    comercio: MerchantIdSchema,
    /** The new status is always the other one. An inactive merchant is not changed here. */
    estadoVisto: z.enum(['ACTIVE', 'SUSPENDED'], HIDDEN),
  },
  HIDDEN,
);

const RenewSchema = z.strictObject(
  {
    comercio: MerchantIdSchema,
    tipo: z.enum(['real', 'prueba'], HIDDEN),
    /** Empty when there was no key of that kind. */
    llaveVista: z.union([z.literal(''), z.uuid(HIDDEN)], HIDDEN),
    anterior: z.enum(['24h', 'anular'], { error: 'Elige qué pasa con la llave anterior.' }),
  },
  HIDDEN,
);

function failed(message: string): { readonly kind: 'ERROR'; readonly message: string } {
  return { kind: 'ERROR', message };
}

function invalid(error: z.ZodError): ReturnType<typeof failed> {
  return failed(error.issues[0]?.message ?? 'Revisa los datos.');
}

function unavailable(task: string, error: unknown): ReturnType<typeof failed> {
  console.error(`${task}:`, error instanceof Error ? error.message : 'error desconocido');
  return failed(UNAVAILABLE);
}

export async function createMerchant(form: FormData): Promise<CredentialsState> {
  const staff = await requirePermission('merchants.manage');
  const input = CreateSchema.safeParse(Object.fromEntries(form));
  if (!input.success) {
    return invalid(input.error);
  }
  const { codigo, nombre, correo, tarifa } = input.data;
  try {
    const result = await getContainer().createMerchant.execute({
      code: codigo,
      name: nombre,
      contactEmail: correo,
      rateCop: tarifa,
      userId: staff.userId,
    });
    if (result.kind === 'CODE_TAKEN') {
      return failed(`El código ${codigo} ya es de otro comercio. Elige otro.`);
    }
    refresh();
    return { kind: 'ISSUED', credentials: result.credentials };
  } catch (error: unknown) {
    return unavailable('Falló la creación de un comercio', error);
  }
}

export async function updateMerchant(form: FormData): Promise<MerchantActionState> {
  const staff = await requirePermission('merchants.manage');
  const input = UpdateSchema.safeParse(Object.fromEntries(form));
  if (!input.success) {
    return invalid(input.error);
  }
  const { comercio, nombre, correo, tarifa, nombreVisto, correoVisto, tarifaVista } = input.data;
  const seen = { name: nombreVisto, contactEmail: correoVisto, rateCop: tarifaVista };
  const data = { name: nombre, contactEmail: correo, rateCop: tarifa };
  if (nombre === nombreVisto && correo === correoVisto && tarifa === tarifaVista) {
    return failed('No cambiaste ningún dato.');
  }
  try {
    const isSaved = await getContainer().merchants.update({
      merchantId: comercio,
      userId: staff.userId,
      seen,
      data,
    });
    refresh();
    return isSaved ? { kind: 'DONE', message: 'Los datos quedaron guardados.' } : failed(STALE_DATA);
  } catch (error: unknown) {
    return unavailable('Falló el cambio de un comercio', error);
  }
}

export async function setMerchantStatus(form: FormData): Promise<MerchantActionState> {
  const staff = await requirePermission('merchants.suspend');
  const input = StatusSchema.safeParse(Object.fromEntries(form));
  if (!input.success) {
    return invalid(input.error);
  }
  const { comercio, estadoVisto } = input.data;
  const status = estadoVisto === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
  try {
    const isChanged = await getContainer().merchants.changeStatus({
      merchantId: comercio,
      userId: staff.userId,
      seen: estadoVisto,
      status,
    });
    refresh();
    if (!isChanged) {
      return failed('Otra persona ya cambió el estado de este comercio.');
    }
    return {
      kind: 'DONE',
      message:
        status === 'ACTIVE'
          ? 'El comercio está activo: ya puede enviar órdenes.'
          : 'El comercio quedó suspendido: sus órdenes nuevas se rechazan.',
    };
  } catch (error: unknown) {
    return unavailable('Falló el cambio de estado de un comercio', error);
  }
}

export async function renewApiKey(form: FormData): Promise<CredentialsState> {
  const staff = await requirePermission('merchants.manage');
  const input = RenewSchema.safeParse(Object.fromEntries(form));
  if (!input.success) {
    return invalid(input.error);
  }
  const { comercio, tipo, llaveVista, anterior } = input.data;
  try {
    const credential = await getContainer().renewApiKey.execute({
      merchantId: comercio,
      userId: staff.userId,
      seenKeyId: llaveVista === '' ? null : llaveVista,
      revokesNow: anterior === 'anular',
      isTest: tipo === 'prueba',
    });
    refresh();
    return credential === null
      ? failed('Otra persona ya renovó esta llave. No se creó otra: revisa la actual.')
      : { kind: 'ISSUED', credentials: [credential] };
  } catch (error: unknown) {
    return unavailable('Falló la renovación de una llave', error);
  }
}
