import type { DlqEvent } from '../../domain/entities/dlq-event';
import type { Compensation } from '../../domain/entities/compensation';
import type { PurchaseRecord } from '../../domain/entities/purchase';

export interface InvalidNoticeInput {
  /** Pub/Sub message id: a redelivered notice is stored once. */
  readonly messageId: string | null;
  readonly rawBody: string;
  readonly reason: string;
}

/** What the operator found out in ClimateTrade about an uncertain purchase. */
export type UncertainPurchaseOutcome =
  | { readonly kind: 'NOT_PURCHASED' }
  | { readonly kind: 'PURCHASED'; readonly purchase: PurchaseRecord };

export interface ReopenInput {
  readonly dlqEventId: string;
  readonly operatorId: string;
  readonly compensationId: string;
  readonly outcome: UncertainPurchaseOutcome | null;
}

export interface DlqEventRepository {
  recordInvalidNotice(input: InvalidNoticeInput): Promise<void>;
  findEvent(dlqEventId: string): Promise<DlqEvent | null>;
  findCompensation(compensationId: string): Promise<Compensation | null>;
  /** True when an order already holds that ClimateTrade reference. */
  isPurchaseRecorded(txId: string): Promise<boolean>;
  /** Id of an active SUPERADMIN or STA_OPERATOR with that email, or null. */
  findAuthorizedOperatorId(email: string): Promise<string | null>;
  /**
   * Puts the order back in the worker's hands and resolves the event, in one transaction.
   * False when someone else resolved it first.
   */
  reopen(input: ReopenInput): Promise<boolean>;
}
