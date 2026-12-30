import { z } from 'zod';

const PREPRODUCTION_CLIMATETRADE_ORIGIN = 'https://pre.backend.climatetrade.com';

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === undefined || value.length === 0 ? undefined : value));

function hasPreproductionOrigin(value: string): boolean {
  try {
    return new URL(value).origin === PREPRODUCTION_CLIMATETRADE_ORIGIN;
  } catch {
    return false;
  }
}

/**
 * This phase only runs in preproduction, so every value that could reach real money
 * or a real buyer is pinned here. Messages never include the rejected value.
 */
const EnvSchema = z
  .object({
    APP_STAGE: z.literal('preproduction', {
      errorMap: () => ({ message: "solo se admite 'preproduction' en esta fase" }),
    }),
    PORT: z.coerce.number().int().min(1).max(65535).default(8081),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z
      .string({ required_error: 'es obligatoria' })
      .trim()
      .min(1, 'es obligatoria'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
    DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
    WORKER_SWEEP_INTERVAL_MS: z.coerce.number().int().min(0).default(5000),
    CLIMATETRADE_PROVIDER: z.enum(['mock', 'http']).default('mock'),
    CLIMATETRADE_BASE_URL: z
      .string()
      .trim()
      .default(PREPRODUCTION_CLIMATETRADE_ORIGIN)
      .refine(hasPreproductionOrigin, {
        message: `solo se admite el servidor de preproducción (${PREPRODUCTION_CLIMATETRADE_ORIGIN})`,
      }),
    CLIMATETRADE_INTEGRATION_CODE: z
      .literal('prueba', {
        errorMap: () => ({ message: "solo se admite la integración 'prueba' en esta fase" }),
      })
      .default('prueba'),
    CLIMATETRADE_API_KEY: optionalText,
    EMAIL_PROVIDER: z.enum(['mock', 'brevo']).default('mock'),
    BREVO_API_KEY: optionalText,
    EMAIL_REDIRECT_TO: z
      .string({ required_error: 'es obligatorio: indica el buzón de pruebas de STA' })
      .trim()
      .email('debe ser un correo válido: el buzón de pruebas de STA'),
    EMAIL_SENDER_ADDRESS: optionalText,
    EMAIL_SENDER_NAME: z.string().trim().min(1).default('Saving The Amazon'),
    FX_PROVIDER: z.enum(['mock', 'trm']).default('mock'),
  })
  .superRefine((env, ctx) => {
    const requireValue = (
      name: 'CLIMATETRADE_API_KEY' | 'BREVO_API_KEY' | 'EMAIL_SENDER_ADDRESS',
      reason: string,
    ): void => {
      if (env[name] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message: `es obligatoria cuando ${reason}`,
        });
      }
    };

    if (env.CLIMATETRADE_PROVIDER === 'http') {
      requireValue('CLIMATETRADE_API_KEY', 'CLIMATETRADE_PROVIDER=http');
    }
    if (env.EMAIL_PROVIDER === 'brevo') {
      requireValue('BREVO_API_KEY', 'EMAIL_PROVIDER=brevo');
      requireValue('EMAIL_SENDER_ADDRESS', 'EMAIL_PROVIDER=brevo');
    }
  });

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(rawEnv: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = EnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración no válida. ${formatted}`);
  }
  return parsed.data;
}
