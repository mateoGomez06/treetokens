import type { Compensation } from './entities/compensation';

export type ProcessingStep =
  | 'PURCHASE'
  | 'UNCERTAIN_PURCHASE'
  | 'CERTIFICATE'
  | 'EMAIL'
  /** Nothing left for the worker: delivered, simulated, or waiting for an operator. */
  | 'FINISHED';

type StepInput = Pick<
  Compensation,
  | 'status'
  | 'emailStatus'
  | 'isTest'
  | 'climatetradeTxId'
  | 'certificateUrl'
  | 'purchaseRequestedAt'
>;

/** The step is never stored: it is derived from the data so the two can never disagree. */
export function resolveProcessingStep(order: StepInput): ProcessingStep {
  if (order.status === 'PENDING' || order.status === 'PROCESSING') {
    const isUncertain = order.purchaseRequestedAt !== null && order.climatetradeTxId === null;
    return isUncertain ? 'UNCERTAIN_PURCHASE' : 'PURCHASE';
  }

  if (order.status === 'FAILED' || order.isTest || order.emailStatus !== 'PENDING') {
    return 'FINISHED';
  }

  return order.certificateUrl === null ? 'CERTIFICATE' : 'EMAIL';
}
