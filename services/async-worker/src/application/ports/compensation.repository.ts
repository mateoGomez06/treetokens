import type { Reservation, ReservedCompensation } from '../../domain/entities/compensation';
import type { PurchaseRecord } from '../../domain/entities/purchase';
import type { ProcessingStep } from '../../domain/processing-step';

export interface RecordPurchaseInput {
  readonly compensationId: string;
  readonly purchase: PurchaseRecord;
  readonly kgCo2: number;
  readonly fxRate: number | null;
}

export interface ScheduleRetryInput {
  readonly delayMs: number;
  readonly lastError: string;
  /** True only when it is certain that nothing was bought. */
  readonly clearPurchaseMark: boolean;
}

export interface ContingencyInput {
  readonly step: ProcessingStep;
  readonly errorCode: string;
  readonly detail: string;
  readonly attempts: number;
  /** True only when it is certain that nothing was bought. */
  readonly clearPurchaseMark: boolean;
}

/**
 * The database is the source of truth for state and retries. Methods that take a
 * Reservation have no effect when it expired and another process took the order.
 */
export interface CompensationRepository {
  exists(compensationId: string): Promise<boolean>;
  /** Null when the order is busy, waiting for its next attempt, finished or unknown. */
  claimById(compensationId: string): Promise<ReservedCompensation | null>;
  claimDue(limit: number): Promise<readonly ReservedCompensation[]>;
  release(reservation: Reservation): Promise<void>;
  /** Releases the order until later without spending an attempt. */
  postpone(reservation: Reservation, delayMs: number): Promise<void>;
  /** Counts the attempt before acting, so a crash also spends it. Null when the reservation was lost. */
  beginAttempt(reservation: Reservation): Promise<number | null>;
  completeTestOrder(reservation: Reservation, kgCo2: number): Promise<void>;
  /** Must be committed before calling ClimateTrade. False when the reservation was lost. */
  markPurchaseRequested(reservation: Reservation, kgCo2: number, fxRate: number): Promise<boolean>;
  /** Only after confirming the earlier purchase does not exist. False when the reservation was lost. */
  clearPurchaseMark(reservation: Reservation): Promise<boolean>;
  /** Stores the purchase and the merchant debit in one transaction. */
  recordPurchase(input: RecordPurchaseInput): Promise<void>;
  recordCertificate(reservation: Reservation, certificateUrl: string): Promise<boolean>;
  recordEmailSent(compensationId: string, messageId: string | null): Promise<void>;
  scheduleRetry(reservation: Reservation, input: ScheduleRetryInput): Promise<void>;
  /** Marks the failure and creates its single dlq_events row in one transaction. */
  sendToContingency(reservation: Reservation, input: ContingencyInput): Promise<void>;
}
