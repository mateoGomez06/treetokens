import type { LedgerKind, LedgerSide } from '../../domain/ledger';
import type { UtcRange } from '../../domain/month';
import type { PageCursor } from '../../domain/page-cursor';

/** One merchant in one month: opening + charges - payments + adjustments = closing. */
export interface AccountStatement {
  readonly merchantId: string;
  readonly code: string;
  readonly name: string;
  readonly openingCop: number;
  readonly chargesCop: number;
  readonly paymentsCop: number;
  /** Below zero when the adjustments lowered the debt. */
  readonly adjustmentsCop: number;
  readonly closingCop: number;
  readonly movementCount: number;
  /** What it owes today, whatever the month shown. */
  readonly balanceCop: number;
  /** Stored balance minus the sum of every movement. Anything but 0 is a fault. */
  readonly discrepancyCop: number;
}

/** It never holds data of the buyer. */
export interface LedgerEntry {
  readonly id: string;
  readonly kind: LedgerKind;
  readonly side: LedgerSide;
  readonly amountCop: number;
  readonly merchantName: string;
  /** Order number for a charge, bank reference for a payment. */
  readonly reference: string;
  /** Only for charges. */
  readonly orderId: string | null;
  /** Only for adjustments. */
  readonly reason: string | null;
  /** Null for the charges, which nobody types. */
  readonly registeredBy: string | null;
  readonly createdAt: Date;
}

export interface LedgerScope {
  readonly range: UtcRange;
  readonly merchantCode: string | null;
}

export interface LedgerListQuery extends LedgerScope {
  readonly after: PageCursor | null;
  readonly limit: number;
}

export interface LedgerPage {
  readonly entries: readonly LedgerEntry[];
  /** Null on the last page. */
  readonly next: PageCursor | null;
}

interface NewMovement {
  readonly merchantId: string;
  readonly userId: string;
  readonly amountCop: number;
  /** Unique per merchant and kind, regardless of upper or lower case. */
  readonly reference: string;
  /** The person accepted that the merchant ends with a balance in its favor. */
  readonly acceptsCredit: boolean;
}

export interface NewPayment extends NewMovement {
  readonly kind: 'PAYMENT';
}

export interface NewAdjustment extends NewMovement {
  readonly kind: 'ADJUSTMENT';
  readonly side: LedgerSide;
  readonly reason: string;
}

export type RegisterResult =
  | { readonly kind: 'REGISTERED'; readonly merchantName: string; readonly balanceCop: number }
  | { readonly kind: 'DUPLICATE_REFERENCE'; readonly existing: LedgerEntry }
  | { readonly kind: 'EXCEEDS_DEBT'; readonly balanceCop: number }
  | { readonly kind: 'MERCHANT_NOT_FOUND' };

export interface LedgerRepository {
  /** Every merchant, also those without movements. */
  listStatements(range: UtcRange): Promise<readonly AccountStatement[]>;
  /** Newest first. */
  list(query: LedgerListQuery): Promise<LedgerPage>;
  /** Oldest first and complete, for the file. */
  listAll(scope: LedgerScope): Promise<readonly LedgerEntry[]>;
  /** Also writes the change log. Movements are permanent: nothing edits or deletes them. */
  register(movement: NewPayment | NewAdjustment): Promise<RegisterResult>;
}
