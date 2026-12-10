import { z } from 'zod';

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z
      .string()
      .trim()
      .min(1, 'DATABASE_URL is required')
      .default('postgresql://postgres:postgres@localhost:5432/treetokens_db'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
    DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
    SECRET_DECRYPTOR_PROVIDER: z.enum(['local', 'kms']).default('local'),
    LOCAL_ENCRYPTION_KEY: z.string().trim().optional(),
    GCP_KMS_KEY_NAME: z.string().trim().optional(),
    EVENT_PUBLISHER_PROVIDER: z.enum(['local', 'pubsub']).default('local'),
    GCP_PUBSUB_TOPIC: z.string().trim().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.SECRET_DECRYPTOR_PROVIDER === 'local') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SECRET_DECRYPTOR_PROVIDER'],
        message:
          'SECRET_DECRYPTOR_PROVIDER=local is strictly prohibited when NODE_ENV=production (Constitution Sec 3.3). Use kms.',
      });
    }

    if (env.SECRET_DECRYPTOR_PROVIDER === 'kms' && !env.GCP_KMS_KEY_NAME) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GCP_KMS_KEY_NAME'],
        message: 'GCP_KMS_KEY_NAME is required when SECRET_DECRYPTOR_PROVIDER=kms.',
      });
    }

    if (env.EVENT_PUBLISHER_PROVIDER === 'pubsub' && !env.GCP_PUBSUB_TOPIC) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GCP_PUBSUB_TOPIC'],
        message: 'GCP_PUBSUB_TOPIC is required when EVENT_PUBLISHER_PROVIDER=pubsub.',
      });
    }
  });

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(rawEnv: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = EnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}
