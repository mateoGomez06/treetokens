import { resolveProcessingStep } from '../../../src/domain/processing-step';
import { buildOrder } from '../helpers/worker-fixture';

const requested = new Date('2026-12-30T15:00:00Z');
const bought = { status: 'COMPLETED', climatetradeTxId: 'tx', purchaseRequestedAt: requested } as const;

describe('resolveProcessingStep', () => {
  it.each([
    ['a new order', buildOrder(), 'PURCHASE'],
    ['a retry after a confirmed rejection', buildOrder({ status: 'PROCESSING' }), 'PURCHASE'],
    [
      'a purchase without an answer',
      buildOrder({ status: 'PROCESSING', purchaseRequestedAt: requested }),
      'UNCERTAIN_PURCHASE',
    ],
    ['a purchase without certificate', buildOrder(bought), 'CERTIFICATE'],
    ['a certificate not emailed', buildOrder({ ...bought, certificateUrl: 'https://c' }), 'EMAIL'],
    [
      'a delivered order',
      buildOrder({ ...bought, certificateUrl: 'https://c', emailStatus: 'SENT' }),
      'FINISHED',
    ],
    ['an email in contingency', buildOrder({ ...bought, emailStatus: 'FAILED' }), 'FINISHED'],
    ['a simulated order', buildOrder({ status: 'COMPLETED', isTest: true }), 'FINISHED'],
    [
      'an uncertain purchase in contingency',
      buildOrder({ status: 'FAILED', purchaseRequestedAt: requested }),
      'FINISHED',
    ],
  ])('%s', (_name, order, expected) => {
    expect(resolveProcessingStep(order)).toBe(expected);
  });
});
