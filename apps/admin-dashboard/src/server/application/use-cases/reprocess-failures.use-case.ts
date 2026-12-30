import type { FailureRepository } from '../ports/failure.repository';
import type { ReprocessRequest, ReprocessResult, WorkerClient } from '../ports/worker-client';

/** One by one, so this is how long a person may have to wait. */
const MAX_PER_CLICK = 50;

export interface BulkReprocessResult {
  readonly returned: number;
  /** They need a person to say whether the purchase was made. */
  readonly uncertain: number;
  readonly failed: number;
  /** Not attempted yet: over the limit, or left out because the worker stopped answering. */
  readonly remaining: number;
}

/**
 * The worker decides whether an order can go back and does it. The panel never touches the
 * order: two versions of that rule could end up buying twice.
 */
export class ReprocessFailuresUseCase {
  public constructor(
    private readonly failures: FailureRepository,
    private readonly worker: WorkerClient,
  ) {}

  public async one(request: ReprocessRequest): Promise<ReprocessResult> {
    const result = await this.worker.reprocess(request);
    if (result.kind !== 'NO_ANSWER') {
      return result;
    }
    const resolution = (await this.failures.findById(request.failureId))?.resolution ?? null;
    if (resolution === null) {
      return result;
    }
    const isMine =
      resolution.kind === 'REPROCESSED' &&
      resolution.resolvedBy?.toLowerCase() === request.operatorEmail.toLowerCase();
    return isMine ? { kind: 'REPROCESSED' } : { kind: 'REJECTED', reason: 'ALREADY_RESOLVED' };
  }

  public async allPending(operatorEmail: string): Promise<BulkReprocessResult> {
    let returned = 0;
    let failed = 0;
    for (const failureId of await this.failures.listRetryableIds(MAX_PER_CLICK)) {
      const result = await this.one({ failureId, operatorEmail, answer: null });
      if (result.kind === 'REPROCESSED') {
        returned += 1;
      } else if (result.kind === 'NO_ANSWER') {
        // Each attempt can take 15 seconds: the rest would only make the person wait.
        failed += 1;
        break;
      } else if (result.reason !== 'ALREADY_RESOLVED') {
        failed += 1;
      }
    }
    const pending = await this.failures.countPending();
    return {
      returned,
      uncertain: pending.uncertain,
      failed,
      remaining: Math.max(pending.retryable - failed, 0),
    };
  }
}
