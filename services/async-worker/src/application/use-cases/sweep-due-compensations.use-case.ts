import { describeError } from '../../domain/error-detail';
import type { Clock } from '../ports/clock';
import type { CompensationRepository } from '../ports/compensation.repository';
import type { Logger } from '../ports/logger';
import type { ProcessCompensationUseCase } from './process-compensation.use-case';

const MAX_ORDERS_PER_SWEEP = 20;
const CONCURRENCY = 5;
const STOP_CLAIMING_AFTER_MS = 50_000;

export interface SweepSummary {
  readonly claimed: number;
  readonly completed: number;
  readonly rescheduled: number;
  readonly failed: number;
}

export interface SweepDueCompensationsDeps {
  readonly repository: CompensationRepository;
  readonly processCompensation: ProcessCompensationUseCase;
  readonly clock: Clock;
  readonly logger: Logger;
}

/** Picks up orders whose notice was lost and retries whose time has come. */
export class SweepDueCompensationsUseCase {
  private readonly deps: SweepDueCompensationsDeps;

  public constructor(deps: SweepDueCompensationsDeps) {
    this.deps = deps;
  }

  public async execute(): Promise<SweepSummary> {
    const { repository, processCompensation, clock, logger } = this.deps;
    const deadline = clock.now().getTime() + STOP_CLAIMING_AFTER_MS;
    const summary = { claimed: 0, completed: 0, rescheduled: 0, failed: 0 };
    let slotsLeft = MAX_ORDERS_PER_SWEEP;

    // Each lane reserves one order right before processing it: a whole batch reserved
    // upfront could expire while its last orders wait for their turn.
    const runLane = async (): Promise<void> => {
      while (slotsLeft > 0 && clock.now().getTime() < deadline) {
        slotsLeft -= 1;
        const [order] = await repository.claimDue(1);
        if (order === undefined) {
          return;
        }
        summary.claimed += 1;
        try {
          const outcome = await processCompensation.processReserved(order);
          if (outcome === 'COMPLETED') {
            summary.completed += 1;
          } else if (outcome === 'FAILED') {
            summary.failed += 1;
          } else {
            summary.rescheduled += 1;
          }
        } catch (error: unknown) {
          // One order must not stop the rest. Its reservation expires and it is retried.
          summary.rescheduled += 1;
          logger.error(
            { compensation_id: order.id, reason: describeError(error) },
            'Unexpected error while processing a compensation',
          );
        }
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, runLane));
    if (summary.claimed > 0) {
      logger.info({ ...summary }, 'Sweep finished');
    }
    return summary;
  }
}
