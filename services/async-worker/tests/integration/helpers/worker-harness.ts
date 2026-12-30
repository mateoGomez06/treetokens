import { HandleDeadLetterUseCase } from '../../../src/application/use-cases/handle-dead-letter.use-case';
import { HandleNoticeUseCase } from '../../../src/application/use-cases/handle-notice.use-case';
import { ProcessCompensationUseCase } from '../../../src/application/use-cases/process-compensation.use-case';
import { ReprocessDlqEventUseCase } from '../../../src/application/use-cases/reprocess-dlq-event.use-case';
import { SweepDueCompensationsUseCase } from '../../../src/application/use-cases/sweep-due-compensations.use-case';
import type { Logger } from '../../../src/application/ports/logger';
import { MockClimateTradeAdapter } from '../../../src/infrastructure/climatetrade/mock-climatetrade.adapter';
import { systemClock } from '../../../src/infrastructure/clients/system-clock';
import { MockMailerAdapter } from '../../../src/infrastructure/email/mock-mailer.adapter';
import { MockFxRateAdapter } from '../../../src/infrastructure/fx/mock-fx-rate.adapter';
import { PgCompensationRepository } from '../../../src/infrastructure/postgres/pg-compensation.repository';
import { PgDlqEventRepository } from '../../../src/infrastructure/postgres/pg-dlq-event.repository';
import type { TestDatabase } from './test-database';

export const TEST_INBOX = 'pruebas@example.com';
export const OPERATOR_EMAIL = 'admin@savingtheamazon.org';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };

/** The real worker on a real database, with simulated third parties. */
export function createWorkerHarness(database: TestDatabase) {
  const climateTrade = new MockClimateTradeAdapter();
  const mailer = new MockMailerAdapter();
  const fxRateProvider = new MockFxRateAdapter();
  const repository = new PgCompensationRepository(database.pool);
  const dlqEvents = new PgDlqEventRepository(database.pool);

  const processCompensation = new ProcessCompensationUseCase({
    repository,
    offsetProvider: climateTrade,
    mailer,
    fxRateProvider,
    clock: systemClock,
    random: () => 0.5,
    logger: silentLogger,
    emailRedirectTo: TEST_INBOX,
  });
  const sweep = new SweepDueCompensationsUseCase({
    repository,
    processCompensation,
    clock: systemClock,
    logger: silentLogger,
  });

  return {
    climateTrade,
    mailer,
    fxRateProvider,
    repository,
    dlqEvents,
    processCompensation,
    sweep,
    reprocess: new ReprocessDlqEventUseCase(dlqEvents),
    handleNotice: new HandleNoticeUseCase({ processCompensation, dlqEvents, logger: silentLogger }),
    handleDeadLetter: new HandleDeadLetterUseCase({ repository, dlqEvents, logger: silentLogger }),
    /** Lets `rounds` retries become due, one after another. */
    sweepAfterEachWait: async (rounds: number): Promise<void> => {
      for (let round = 0; round < rounds; round += 1) {
        await database.advanceClock(90);
        await sweep.execute();
      }
    },
  };
}

export type WorkerHarness = ReturnType<typeof createWorkerHarness>;
