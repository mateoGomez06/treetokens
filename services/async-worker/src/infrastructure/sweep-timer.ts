import type { Logger } from '../application/ports/logger';
import { describeError } from '../domain/error-detail';

export interface SweepTimer {
  /** Stops the timer and waits for the sweep in progress. */
  stop(): Promise<void>;
}

/** Local replacement for Cloud Scheduler. Skips a turn while the previous sweep is running. */
export function startSweepTimer(
  sweep: () => Promise<unknown>,
  intervalMs: number,
  logger: Logger,
): SweepTimer {
  let inProgress: Promise<void> | null = null;

  const timer = setInterval(() => {
    if (inProgress !== null) {
      return;
    }
    inProgress = sweep()
      .then(() => undefined)
      .catch((error: unknown) => {
        logger.error({ reason: describeError(error) }, 'Sweep failed');
      })
      .finally(() => {
        inProgress = null;
      });
  }, intervalMs);

  return {
    stop: async () => {
      clearInterval(timer);
      await inProgress;
    },
  };
}
