import 'dotenv/config';

import { parseArgs } from 'node:util';
import { z } from 'zod';

import type { UncertainPurchaseOutcome } from '../src/application/ports/dlq-event.repository';
import { ReprocessDlqEventUseCase } from '../src/application/use-cases/reprocess-dlq-event.use-case';
import { describeError } from '../src/domain/error-detail';
import { loadEnv } from '../src/infrastructure/config/env';
import { PgDlqEventRepository } from '../src/infrastructure/postgres/pg-dlq-event.repository';
import { createPostgresPool } from '../src/infrastructure/postgres/pool';
import { assertPreproductionDatabase } from '../src/infrastructure/postgres/stage-guard';

const USAGE = `
Uso:
  npm run reprocess -- --dlq-id <uuid> --operator <correo>

Si no se sabe si la orden se compró, revísala antes en ClimateTrade y agrega:
  --outcome not-purchased
  --outcome purchased --tx-id <id> --cost-amount <valor> --cost-currency <USD> [--certificate-url <https://…>]
`;

const PurchaseArgsSchema = {
  'tx-id': z.string({ required_error: 'es obligatorio' }).trim().min(1).max(100),
  'cost-amount': z
    .string({ required_error: 'es obligatorio' })
    .regex(/^\d+(\.\d+)?$/, 'debe ser un número con punto decimal, por ejemplo 0.0506')
    .transform(Number),
  'cost-currency': z
    .string({ required_error: 'es obligatorio' })
    .regex(/^[A-Z]{3}$/, 'debe ser un código de 3 letras, por ejemplo USD'),
  'certificate-url': z
    .string()
    .url('debe ser un enlace')
    .refine((value) => value.startsWith('https://'), 'debe empezar por https://')
    .optional(),
};

const CommonArgsSchema = {
  'dlq-id': z.string({ required_error: 'es obligatorio' }).uuid('debe ser un UUID'),
  operator: z.string({ required_error: 'es obligatorio' }).email('debe ser un correo'),
};

const ArgsSchema = z.union([
  z.object({ ...CommonArgsSchema, outcome: z.literal('purchased'), ...PurchaseArgsSchema }).strict(),
  z.object({ ...CommonArgsSchema, outcome: z.literal('not-purchased').optional() }).strict(),
]);

type Args = z.infer<typeof ArgsSchema>;

function readArgs(argv: readonly string[]): Args {
  const text = { type: 'string' } as const;
  const { values } = parseArgs({
    args: [...argv],
    options: {
      'dlq-id': text,
      operator: text,
      outcome: text,
      'tx-id': text,
      'cost-amount': text,
      'cost-currency': text,
      'certificate-url': text,
    },
  });
  // Validates against the variant the operator meant, so that the message is precise.
  const schema = values.outcome === 'purchased' ? ArgsSchema.options[0] : ArgsSchema.options[1];
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `--${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Datos no válidos. ${issues.join('; ')}\n${USAGE}`);
  }
  return parsed.data;
}

function toOutcome(args: Args): UncertainPurchaseOutcome | null {
  if (args.outcome === 'purchased') {
    return {
      kind: 'PURCHASED',
      purchase: {
        txId: args['tx-id'],
        txHashes: [],
        certificateUrl: args['certificate-url'] ?? null,
        costAmount: args['cost-amount'],
        costCurrency: args['cost-currency'],
      },
    };
  }
  return args.outcome === undefined ? null : { kind: 'NOT_PURCHASED' };
}

async function run(): Promise<void> {
  const args = readArgs(process.argv.slice(2));
  const env = loadEnv(process.env);
  const pool = createPostgresPool({
    connectionString: env.DATABASE_URL,
    max: 1,
    idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
  });

  try {
    await assertPreproductionDatabase(pool);
    const reprocess = new ReprocessDlqEventUseCase(new PgDlqEventRepository(pool));
    const result = await reprocess.execute({
      dlqEventId: args['dlq-id'],
      operatorEmail: args.operator,
      outcome: toOutcome(args),
    });
    process.stdout.write(
      `Listo. La orden ${result.externalOrderId} (${result.compensationId}) continúa en el próximo barrido del worker.\n`,
    );
  } finally {
    await pool.end();
  }
}

void run().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error && error.message ? error.message : describeError(error)}\n`);
  process.exitCode = 1;
});
