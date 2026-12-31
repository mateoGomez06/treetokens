import { z } from 'zod';

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === undefined || value.length === 0 ? undefined : value));

const LOCAL_KEY_FORMAT = /^[0-9a-f]{64}$/i;
const KMS_KEY_FORMAT =
  /^projects\/[\w-]+\/locations\/[\w-]+\/keyRings\/[\w-]+\/cryptoKeys\/[\w-]+$/;

function isLocalAddress(url: string): boolean {
  return ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
}

/** Messages never include the rejected value: it could be a secret. */
const EnvSchema = z
  .object({
    APP_STAGE: z.literal('preproduction', {
      error: "solo se admite 'preproduction' en esta fase",
    }),
    DATABASE_URL: z.string({ error: 'es obligatoria' }).trim().min(1, 'es obligatoria'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    PANEL_BASE_URL: z.url({
      protocol: /^https?$/,
      error: 'es obligatoria: la dirección del panel, por ejemplo http://localhost:3001',
    }),
    WORKER_BASE_URL: z.url({
      protocol: /^https?$/,
      error: 'es obligatoria: la dirección del worker, por ejemplo http://localhost:8081',
    }),
    WORKER_AUTH: z.enum(['none', 'google']).default('none'),
    EMAIL_PROVIDER: z.enum(['mock', 'brevo']).default('mock'),
    BREVO_API_KEY: optionalText,
    EMAIL_SENDER_ADDRESS: optionalText,
    EMAIL_SENDER_NAME: z.string().trim().min(1).default('Saving The Amazon'),
    SECRETS_PROVIDER: z.enum(['local', 'kms']).default('local'),
    LOCAL_ENCRYPTION_KEY: optionalText,
    GCP_KMS_KEY_NAME: optionalText,
    /** Cloud Run sets it on its own. */
    K_SERVICE: optionalText,
  })
  .superRefine((env, ctx) => {
    const isLocal = isLocalAddress(env.PANEL_BASE_URL);
    if (!isLocal && !env.PANEL_BASE_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['PANEL_BASE_URL'],
        message: 'debe usar https fuera del equipo local',
      });
    }
    // Without real email the link is printed in the console, and only a developer can read it.
    if (!isLocal && env.EMAIL_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_PROVIDER'],
        message: "debe ser 'brevo' fuera del equipo local",
      });
    }
    // The worker in the cloud only answers to someone Google recognizes.
    const isWorkerLocal = isLocalAddress(env.WORKER_BASE_URL);
    if (isWorkerLocal !== isLocal) {
      ctx.addIssue({
        code: 'custom',
        path: ['WORKER_BASE_URL'],
        message: 'el panel y el worker deben estar los dos en este equipo o los dos en la nube',
      });
    } else if (isWorkerLocal !== (env.WORKER_AUTH === 'none')) {
      ctx.addIssue({
        code: 'custom',
        path: ['WORKER_AUTH'],
        message: "debe ser 'none' en el equipo local y 'google' en la nube",
      });
    } else if (!isWorkerLocal && !env.WORKER_BASE_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['WORKER_BASE_URL'],
        message: 'debe usar https fuera del equipo local',
      });
    }
    // A secret encrypted with a key kept in a file is not protected outside this computer.
    const isInCloud = !isLocal || env.K_SERVICE !== undefined;
    if (isInCloud !== (env.SECRETS_PROVIDER === 'kms')) {
      ctx.addIssue({
        code: 'custom',
        path: ['SECRETS_PROVIDER'],
        message: "debe ser 'local' en el equipo local y 'kms' en la nube",
      });
    } else if (!isInCloud && !LOCAL_KEY_FORMAT.test(env.LOCAL_ENCRYPTION_KEY ?? '')) {
      ctx.addIssue({
        code: 'custom',
        path: ['LOCAL_ENCRYPTION_KEY'],
        message: 'es obligatoria: 64 caracteres hexadecimales, los mismos de la API de Ingesta',
      });
    } else if (isInCloud && !KMS_KEY_FORMAT.test(env.GCP_KMS_KEY_NAME ?? '')) {
      ctx.addIssue({
        code: 'custom',
        path: ['GCP_KMS_KEY_NAME'],
        message: 'es obligatoria: projects/…/locations/…/keyRings/…/cryptoKeys/…',
      });
    }
    if (env.EMAIL_PROVIDER === 'brevo') {
      for (const name of ['BREVO_API_KEY', 'EMAIL_SENDER_ADDRESS'] as const) {
        if (env[name] === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [name],
            message: 'es obligatoria cuando EMAIL_PROVIDER=brevo',
          });
        }
      }
    }
  });

export type PanelEnv = z.infer<typeof EnvSchema>;

export function loadEnv(rawEnv: Readonly<Record<string, string | undefined>>): PanelEnv {
  const parsed = EnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración no válida. ${formatted}`);
  }
  return parsed.data;
}
