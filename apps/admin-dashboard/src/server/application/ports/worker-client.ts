/** Same codes as `POST /admin/dlq-events/{id}/reprocess` in the worker. */
export const WORKER_REJECTIONS = [
  'INVALID_REQUEST',
  'OPERATOR_NOT_AUTHORIZED',
  'EVENT_NOT_FOUND',
  'ALREADY_RESOLVED',
  'EVENT_WITHOUT_ORDER',
  'NOT_IN_CONTINGENCY',
  'OUTCOME_REQUIRED',
  'OUTCOME_NOT_EXPECTED',
  'PURCHASE_ALREADY_USED',
] as const;

export type WorkerRejection = (typeof WORKER_REJECTIONS)[number];

/** What the operator found in ClimateTrade about an uncertain purchase. */
export type PurchaseAnswer =
  | { readonly kind: 'NOT_PURCHASED' }
  | {
      readonly kind: 'PURCHASED';
      readonly txId: string;
      readonly costAmount: number;
      readonly costCurrency: string;
      readonly certificateUrl: string | null;
    };

export interface ReprocessRequest {
  readonly failureId: string;
  readonly operatorEmail: string;
  readonly answer: PurchaseAnswer | null;
}

export type ReprocessResult =
  | { readonly kind: 'REPROCESSED' }
  | { readonly kind: 'REJECTED'; readonly reason: WorkerRejection }
  /** The worker may have done it anyway: nobody knows until the failure is read again. */
  | { readonly kind: 'NO_ANSWER' };

export interface WorkerClient {
  /** Never throws. */
  reprocess(request: ReprocessRequest): Promise<ReprocessResult>;
}
