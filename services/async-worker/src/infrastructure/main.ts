import 'dotenv/config';

import type { CarbonOffsetProvider } from '../application/ports/carbon-offset-provider';
import type { FxRateProvider } from '../application/ports/fx-rate-provider';
import type { Logger } from '../application/ports/logger';
import type { Mailer } from '../application/ports/mailer';
import { HandleDeadLetterUseCase } from '../application/use-cases/handle-dead-letter.use-case';
import { HandleNoticeUseCase } from '../application/use-cases/handle-notice.use-case';
import { ProcessCompensationUseCase } from '../application/use-cases/process-compensation.use-case';
import { ReprocessDlqEventUseCase } from '../application/use-cases/reprocess-dlq-event.use-case';
import { SweepDueCompensationsUseCase } from '../application/use-cases/sweep-due-compensations.use-case';
import { describeError } from '../domain/error-detail';
import { ClimateTradeHttpAdapter } from './climatetrade/climatetrade-http.adapter';
import { MockClimateTradeAdapter } from './climatetrade/mock-climatetrade.adapter';
import { systemClock } from './clients/system-clock';
import { type AppEnv, loadEnv } from './config/env';
import { BrevoMailerAdapter } from './email/brevo-mailer.adapter';
import { MockMailerAdapter } from './email/mock-mailer.adapter';
import { MockFxRateAdapter } from './fx/mock-fx-rate.adapter';
import { TrmFxRateAdapter } from './fx/trm-fx-rate.adapter';
import { registerAdminRoutes } from './http/routes/admin.route';
import { registerWorkerRoutes } from './http/routes/worker.route';
import { buildServer } from './http/server';
import { PgCompensationRepository } from './postgres/pg-compensation.repository';
import { PgDlqEventRepository } from './postgres/pg-dlq-event.repository';
import { checkDatabaseHealth, createPostgresPool } from './postgres/pool';
import { assertPreproductionDatabase } from './postgres/stage-guard';
import { startSweepTimer } from './sweep-timer';

function createOffsetProvider(env: AppEnv, logger: Logger): CarbonOffsetProvider {
  return env.CLIMATETRADE_PROVIDER === 'http'
    ? new ClimateTradeHttpAdapter({
        baseUrl: env.CLIMATETRADE_BASE_URL,
        apiKey: env.CLIMATETRADE_API_KEY ?? '',
        integrationCode: env.CLIMATETRADE_INTEGRATION_CODE,
        logger,
      })
    : new MockClimateTradeAdapter();
}

function createMailer(env: AppEnv): Mailer {
  return env.EMAIL_PROVIDER === 'brevo'
    ? new BrevoMailerAdapter({
        apiKey: env.BREVO_API_KEY ?? '',
        sender: { name: env.EMAIL_SENDER_NAME, email: env.EMAIL_SENDER_ADDRESS ?? '' },
      })
    : new MockMailerAdapter();
}

function createFxRateProvider(env: AppEnv, logger: Logger): FxRateProvider {
  return env.FX_PROVIDER === 'trm'
    ? new TrmFxRateAdapter({ clock: systemClock, logger })
    : new MockFxRateAdapter();
}

async function bootstrap(): Promise<void> {
  const env = loadEnv(process.env);
  const pool = createPostgresPool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
  });
  const server = buildServer({
    logLevel: env.LOG_LEVEL,
    checkDatabase: () => checkDatabaseHealth(pool),
  });
  const logger = server.log;

  // Without a listener, an idle connection dropped by the server would end the process.
  pool.on('error', (error) => {
    logger.error({ reason: describeError(error) }, 'Idle database connection lost');
  });

  // Nothing can be processed before this check: neither requests nor the sweep.
  await assertPreproductionDatabase(pool);

  const repository = new PgCompensationRepository(pool);
  const dlqEvents = new PgDlqEventRepository(pool);
  const processCompensation = new ProcessCompensationUseCase({
    repository,
    offsetProvider: createOffsetProvider(env, logger),
    mailer: createMailer(env),
    fxRateProvider: createFxRateProvider(env, logger),
    clock: systemClock,
    random: Math.random,
    logger,
    emailRedirectTo: env.EMAIL_REDIRECT_TO,
  });
  const sweepDueCompensations = new SweepDueCompensationsUseCase({
    repository,
    processCompensation,
    clock: systemClock,
    logger,
  });

  registerWorkerRoutes(server, {
    handleNotice: new HandleNoticeUseCase({ processCompensation, dlqEvents, logger }),
    handleDeadLetter: new HandleDeadLetterUseCase({ repository, dlqEvents, logger }),
    sweepDueCompensations,
  });
  registerAdminRoutes(server, { reprocessDlqEvent: new ReprocessDlqEventUseCase(dlqEvents) });
  await server.listen({ port: env.PORT, host: env.HOST });

  const sweepTimer =
    env.WORKER_SWEEP_INTERVAL_MS > 0
      ? startSweepTimer(() => sweepDueCompensations.execute(), env.WORKER_SWEEP_INTERVAL_MS, logger)
      : null;

  logger.info(
    {
      stage: env.APP_STAGE,
      climatetrade: env.CLIMATETRADE_PROVIDER,
      email: env.EMAIL_PROVIDER,
      fx: env.FX_PROVIDER,
      sweep_interval_ms: env.WORKER_SWEEP_INTERVAL_MS,
    },
    'Worker ready',
  );

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    try {
      await sweepTimer?.stop();
      await server.close();
      await pool.end();
      process.exit(0);
    } catch (error: unknown) {
      logger.error({ reason: describeError(error) }, 'Error during graceful shutdown');
      process.exit(1);
    }
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap().catch((error: unknown) => {
  process.stderr.write(`El worker no arrancó. ${describeError(error)}\n`);
  process.exit(1);
});
