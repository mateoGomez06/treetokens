import { buildOrder, createWorkerFixture } from '../helpers/worker-fixture';

const boughtOrder = {
  status: 'COMPLETED',
  climatetradeTxId: 'tx-1',
  certificateUrl: 'https://certificates.mock.invalid/tx-1.pdf',
  kgCo2Offset: 20,
  purchaseRequestedAt: new Date('2026-12-30T14:00:00Z'),
} as const;

describe('ProcessCompensationUseCase: certificate and email', () => {
  it('sends a single email with the certificate', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder(boughtOrder));

    await expect(worker.useCase.execute(order.id)).resolves.toBe('COMPLETED');
    await expect(worker.useCase.execute(order.id)).resolves.toBe('SKIPPED');

    expect(worker.mailer.sentCount(order.id)).toBe(1);
    expect(worker.mailer.sent[0]?.html).toContain(boughtOrder.certificateUrl);
    expect(order).toMatchObject({ emailStatus: 'SENT', brevoMessageId: `<${order.id}@mock.invalid>` });
  });

  it('waits for a late certificate without buying again', async () => {
    const worker = createWorkerFixture();
    worker.climateTrade.purchaseBehavior = 'LATE_CERTIFICATE';
    worker.climateTrade.certificatesReady = false;
    const order = worker.repository.add(buildOrder());

    await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
    expect(order).toMatchObject({ status: 'COMPLETED', certificateUrl: null, emailStatus: 'PENDING' });
    expect(worker.repository.debits).toHaveLength(1);

    worker.climateTrade.certificatesReady = true;
    await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['COMPLETED']);
    expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
    expect(worker.repository.debits).toHaveLength(1);
    expect(worker.mailer.sentCount(order.id)).toBe(1);
  });

  it('gives up on a certificate that never arrives, keeping purchase and debit', async () => {
    const worker = createWorkerFixture();
    worker.climateTrade.purchaseBehavior = 'LATE_CERTIFICATE';
    worker.climateTrade.certificatesReady = false;
    const order = worker.repository.add(buildOrder());

    const outcomes = await worker.processAfterEachWait(order.id, 6);
    expect(outcomes).toEqual([
      ...Array.from({ length: 4 }, () => 'RESCHEDULED'),
      'FAILED',
      'SKIPPED',
    ]);
    expect(order).toMatchObject({ status: 'COMPLETED', emailStatus: 'FAILED' });
    expect(worker.repository.contingencies).toEqual([
      expect.objectContaining({ step: 'CERTIFICATE', errorCode: 'CERTIFICATE_NOT_AVAILABLE', attempts: 5 }),
    ]);
  });

  it('repeats only the email when it fails', async () => {
    const worker = createWorkerFixture();
    worker.mailer.behavior = 'DOWN';
    const order = worker.repository.add(buildOrder());

    await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
    worker.mailer.behavior = 'OK';
    await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['COMPLETED']);

    expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
    expect(worker.repository.debits).toHaveLength(1);
    expect(worker.mailer.sentCount(order.id)).toBe(1);
  });

  it('does not send a second email when the answer to the first one was lost', async () => {
    const worker = createWorkerFixture();
    worker.mailer.behavior = 'LOST_RESPONSE';
    const order = worker.repository.add(buildOrder(boughtOrder));

    await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
    worker.mailer.behavior = 'OK';
    await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['COMPLETED']);

    expect(worker.mailer.sentCount(order.id)).toBe(1);
    expect(order.emailStatus).toBe('SENT');
  });

  it('does not resend blindly while Brevo cannot be queried', async () => {
    const worker = createWorkerFixture();
    worker.mailer.behavior = 'LOST_RESPONSE';
    const order = worker.repository.add(buildOrder(boughtOrder));
    await worker.useCase.execute(order.id);

    worker.mailer.behavior = 'OK';
    worker.mailer.lookupDown = true;
    await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['RESCHEDULED']);
    expect(worker.mailer.sentCount(order.id)).toBe(1);
  });

  it('sends a rejected email to contingency at once, keeping purchase and debit', async () => {
    const worker = createWorkerFixture();
    worker.mailer.behavior = 'REJECTED';
    const order = worker.repository.add(buildOrder());

    await expect(worker.useCase.execute(order.id)).resolves.toBe('FAILED');
    expect(order).toMatchObject({ status: 'COMPLETED', emailStatus: 'FAILED' });
    expect(worker.repository.debits).toHaveLength(1);
    expect(worker.repository.contingencies).toEqual([
      expect.objectContaining({ step: 'EMAIL', errorCode: 'BREVO_HTTP_400', attempts: 1 }),
    ]);
  });
});
