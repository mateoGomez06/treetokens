import { randomUUID } from 'node:crypto';

import type { CarbonOffsetProvider } from '../../../src/application/ports/carbon-offset-provider';
import type { Logger } from '../../../src/application/ports/logger';
import {
  ProcessCompensationUseCase,
  type ProcessOutcome,
} from '../../../src/application/use-cases/process-compensation.use-case';
import type { Compensation } from '../../../src/domain/entities/compensation';
import { MockClimateTradeAdapter } from '../../../src/infrastructure/climatetrade/mock-climatetrade.adapter';
import { MockMailerAdapter } from '../../../src/infrastructure/email/mock-mailer.adapter';
import { MockFxRateAdapter } from '../../../src/infrastructure/fx/mock-fx-rate.adapter';
import { FakeClock } from './fake-clock';
import { InMemoryCompensationRepository } from './in-memory-compensation.repository';

export const TEST_INBOX = 'pruebas@example.com';

export function buildOrder(overrides: Partial<Compensation> = {}): Compensation {
  return {
    id: randomUUID(),
    merchantId: randomUUID(),
    externalOrderId: 'ORD-1042',
    project: { climatetradeProjectId: 774, vintageYear: 2019, minPurchaseKgCo2: 1 },
    bonosQuantity: 2,
    costMerchantCop: 1000,
    status: 'PENDING',
    emailStatus: 'PENDING',
    customerFirstName: 'María',
    customerLastName: 'Gómez',
    certificateLanguage: 'es',
    isTest: false,
    kgCo2Offset: null,
    fxRate: null,
    climatetradeTxId: null,
    certificateUrl: null,
    purchaseRequestedAt: null,
    ...overrides,
  };
}

export interface LogEntry {
  readonly level: 'info' | 'warn' | 'error';
  readonly fields: Readonly<Record<string, unknown>>;
  readonly message: string;
}

export function createRecordingLogger(): Logger & { readonly entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const record =
    (level: LogEntry['level']) =>
    (fields: Readonly<Record<string, unknown>>, message: string): void => {
      entries.push({ level, fields, message });
    };
  return { entries, info: record('info'), warn: record('warn'), error: record('error') };
}

export function createWorkerFixture(options: { readonly offsetProvider?: CarbonOffsetProvider } = {}) {
  const clock = new FakeClock();
  const repository = new InMemoryCompensationRepository(clock);
  const climateTrade = new MockClimateTradeAdapter();
  const mailer = new MockMailerAdapter();
  const fxRateProvider = new MockFxRateAdapter();
  const logger = createRecordingLogger();
  const useCase = new ProcessCompensationUseCase({
    repository,
    offsetProvider: options.offsetProvider ?? climateTrade,
    mailer,
    fxRateProvider,
    clock,
    random: () => 0.5,
    logger,
    emailRedirectTo: TEST_INBOX,
  });

  return {
    clock,
    repository,
    climateTrade,
    mailer,
    fxRateProvider,
    logger,
    useCase,
    /** Processes the order `times` times, letting each scheduled wait go by. */
    processAfterEachWait: async (id: string, times: number): Promise<ProcessOutcome[]> => {
      const outcomes: ProcessOutcome[] = [];
      for (let round = 0; round < times; round += 1) {
        clock.advanceMinutes(90);
        outcomes.push(await useCase.execute(id));
      }
      return outcomes;
    },
  };
}
