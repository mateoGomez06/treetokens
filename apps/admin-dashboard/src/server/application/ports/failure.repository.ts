import type { FailureCause } from '../../domain/failure-cause';
import type { FailureAction, FailureView } from '../../domain/failure-state';
import type { PageCursor } from '../../domain/page-cursor';

export interface FailureResolution {
  /** A closed failure was given up with a reason. A reprocessed one went back to the worker. */
  readonly kind: 'REPROCESSED' | 'CLOSED';
  readonly note: string | null;
  /** Null when the account no longer exists. */
  readonly resolvedBy: string | null;
  readonly resolvedAt: Date | null;
}

/** Row of the list. The buyer's email is already partly hidden. */
export interface FailureSummary {
  readonly id: string;
  readonly cause: FailureCause;
  readonly stepName: string;
  readonly attempts: number;
  readonly createdAt: Date;
  /** Null when the notice was unreadable or pointed to an order that does not exist. */
  readonly order: {
    readonly id: string;
    readonly externalOrderId: string;
    readonly merchantName: string;
    readonly customerName: string;
    readonly maskedEmail: string;
  } | null;
  /** Null once resolved. */
  readonly action: FailureAction | null;
  readonly resolution: FailureResolution | null;
}

export interface FailurePage {
  readonly failures: readonly FailureSummary[];
  /** Null on the last page. */
  readonly next: PageCursor | null;
}

export interface FailureDetail extends FailureSummary {
  /** What the operator needs to recognize the purchase in ClimateTrade. */
  readonly purchase: {
    readonly customerEmail: string;
    readonly bonos: number;
    readonly costMerchantCop: number;
    readonly projectName: string;
    readonly vintageYear: number | null;
    readonly kgCo2: number | null;
    readonly requestedAt: Date | null;
  } | null;
  /** What the merchant sent, or the notice as it arrived when it could not be read. */
  readonly originalData: unknown;
}

export interface PendingFailures {
  readonly total: number;
  readonly retryable: number;
  readonly uncertain: number;
}

export interface FailureListQuery {
  readonly view: FailureView;
  readonly after: PageCursor | null;
  readonly limit: number;
}

export interface ClosedFailure {
  readonly failureId: string;
  readonly userId: string;
  readonly note: string;
}

export interface FailureRepository {
  countPending(): Promise<PendingFailures>;
  /** Newest first. */
  list(query: FailureListQuery): Promise<FailurePage>;
  findById(id: string): Promise<FailureDetail | null>;
  /** Oldest first: whoever has waited the most goes first. */
  listRetryableIds(limit: number): Promise<readonly string[]>;
  /** Also writes the change log. False when someone else resolved it first. */
  close(input: ClosedFailure): Promise<boolean>;
}
