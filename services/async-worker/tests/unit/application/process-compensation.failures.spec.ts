import type { CarbonOffsetProvider } from '../../../src/application/ports/carbon-offset-provider';
import { buildOrder, createWorkerFixture } from '../helpers/worker-fixture';

const RESCHEDULED_4_TIMES = Array.from({ length: 4 }, () => 'RESCHEDULED');

describe('ProcessCompensationUseCase: failures', () => {
  it('recovers on its own when ClimateTrade comes back', async () => {
    const worker = createWorkerFixture();
    worker.climateTrade.purchaseBehavior = 'DOWN';
    const order = worker.repository.add(buildOrder());

    await expect(worker.processAfterEachWait(order.id, 4)).resolves.toEqual(RESCHEDULED_4_TIMES);
    worker.climateTrade.purchaseBehavior = 'OK';
    await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['COMPLETED']);

    expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
    expect(worker.repository.debits).toHaveLength(1);
    expect(worker.repository.contingencies).toHaveLength(0);
  });

  it('does not retry before its time', async () => {
    const worker = createWorkerFixture();
    worker.climateTrade.purchaseBehavior = 'DOWN';
    const order = worker.repository.add(buildOrder());

    await worker.useCase.execute(order.id);
    worker.clock.advanceMinutes(0.9);
    await expect(worker.useCase.execute(order.id)).resolves.toBe('SKIPPED');
    worker.clock.advanceMinutes(0.1);
    await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
  });

  it('sends the order to contingency after exactly 5 attempts', async () => {
    const worker = createWorkerFixture();
    worker.climateTrade.purchaseBehavior = 'DOWN';
    const order = worker.repository.add(buildOrder());

    await expect(worker.processAfterEachWait(order.id, 7)).resolves.toEqual([
      ...RESCHEDULED_4_TIMES,
      'FAILED',
      'SKIPPED',
      'SKIPPED',
    ]);

    expect(worker.climateTrade.requests).toHaveLength(5);
    expect(order).toMatchObject({ status: 'FAILED', purchaseRequestedAt: null });
    expect(worker.repository.debits).toHaveLength(0);
    expect(worker.repository.contingencies).toEqual([
      expect.objectContaining({ step: 'PURCHASE', errorCode: 'CLIMATETRADE_HTTP_503', attempts: 5 }),
    ]);
  });

  it('gives insufficient balance its own code', async () => {
    const worker = createWorkerFixture();
    worker.climateTrade.purchaseBehavior = 'INSUFFICIENT_BALANCE';
    const order = worker.repository.add(buildOrder());

    await worker.processAfterEachWait(order.id, 5);
    expect(worker.repository.contingencies[0]?.errorCode).toBe('CLIMATETRADE_INSUFFICIENT_BALANCE');
  });

  it('does not spend retries on a definitive rejection', async () => {
    const worker = createWorkerFixture();
    worker.climateTrade.purchaseBehavior = 'REJECTED';
    const order = worker.repository.add(buildOrder());

    await expect(worker.useCase.execute(order.id)).resolves.toBe('FAILED');
    expect(worker.repository.contingencies).toEqual([
      expect.objectContaining({ errorCode: 'CLIMATETRADE_HTTP_400', attempts: 1 }),
    ]);
  });

  it('raises an alert when ClimateTrade rejects the credentials', async () => {
    const offsetProvider: CarbonOffsetProvider = {
      purchase: async () => ({
        kind: 'NOT_PURCHASED',
        retryable: true,
        errorCode: 'CLIMATETRADE_HTTP_401',
        detail: 'Invalid token',
      }),
      findPurchase: async () => ({ kind: 'NOT_FOUND' }),
      fetchCertificateUrl: async () => null,
    };
    const worker = createWorkerFixture({ offsetProvider });
    const order = worker.repository.add(buildOrder());

    await worker.useCase.execute(order.id);
    expect(worker.logger.entries[0]?.fields).toMatchObject({
      alert: true,
      error_code: 'CLIMATETRADE_HTTP_401',
    });
  });

  describe('uncertain purchase', () => {
    it('records the earlier purchase when ClimateTrade confirms it', async () => {
      const worker = createWorkerFixture();
      worker.climateTrade.purchaseBehavior = 'LOST_RESPONSE';
      const order = worker.repository.add(buildOrder());

      await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
      expect(worker.repository.debits).toHaveLength(0);

      await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['COMPLETED']);
      expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
      expect(worker.repository.debits).toHaveLength(1);
      expect(order.fxRate).toBe(3419.64);
    });

    it('buys again only after confirming that nothing was bought', async () => {
      const worker = createWorkerFixture();
      worker.climateTrade.purchaseBehavior = 'TIMEOUT';
      const order = worker.repository.add(buildOrder());
      await worker.useCase.execute(order.id);

      worker.climateTrade.purchaseBehavior = 'OK';
      await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['COMPLETED']);
      expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
      expect(worker.repository.debits).toHaveLength(1);
    });

    it('asks a person when the purchase cannot be identified', async () => {
      const worker = createWorkerFixture();
      worker.climateTrade.purchaseBehavior = 'LOST_RESPONSE';
      worker.climateTrade.lookupBehavior = 'UNSUPPORTED';
      const order = worker.repository.add(buildOrder());

      await expect(worker.processAfterEachWait(order.id, 3)).resolves.toEqual([
        'RESCHEDULED',
        'FAILED',
        'SKIPPED',
      ]);
      expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
      expect(worker.repository.debits).toHaveLength(0);
      expect(order.purchaseRequestedAt).not.toBeNull();
      expect(worker.repository.contingencies).toEqual([
        expect.objectContaining({ errorCode: 'PURCHASE_OUTCOME_UNKNOWN', attempts: 2 }),
      ]);
    });

    it('never buys again while ClimateTrade cannot be queried', async () => {
      const worker = createWorkerFixture();
      worker.climateTrade.purchaseBehavior = 'LOST_RESPONSE';
      worker.climateTrade.lookupBehavior = 'DOWN';
      const order = worker.repository.add(buildOrder());

      await expect(worker.processAfterEachWait(order.id, 5)).resolves.toEqual([
        ...RESCHEDULED_4_TIMES,
        'FAILED',
      ]);
      expect(worker.climateTrade.requests).toHaveLength(1);
      expect(worker.repository.contingencies[0]).toMatchObject({
        errorCode: 'PURCHASE_OUTCOME_UNKNOWN',
        clearPurchaseMark: false,
      });
    });

    it('waits 5 minutes before asking, without spending an attempt', async () => {
      const worker = createWorkerFixture();
      // Another process died 3 minutes ago, right after requesting the purchase.
      const order = worker.repository.add(
        buildOrder({ status: 'PROCESSING', purchaseRequestedAt: worker.clock.now() }),
      );
      worker.clock.advanceMinutes(3);
      const lookup = jest.spyOn(worker.climateTrade, 'findPurchase');

      await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
      expect(lookup).not.toHaveBeenCalled();
      expect(order.stepAttempts).toBe(0);

      worker.clock.advanceMinutes(2);
      await expect(worker.useCase.execute(order.id)).resolves.toBe('COMPLETED');
      expect(lookup).toHaveBeenCalledTimes(1);
    });

    it('treats an unexpected exception as uncertain, never as a rejection', async () => {
      const worker = createWorkerFixture();
      jest.spyOn(worker.climateTrade, 'purchase').mockRejectedValueOnce(new Error('bug'));
      const order = worker.repository.add(buildOrder());

      await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
      expect(order.purchaseRequestedAt).not.toBeNull();
      expect(order.lastError).toMatch(/^PURCHASE_OUTCOME_UNKNOWN/);
    });

    it('stops when it loses the order before clearing the mark', async () => {
      const worker = createWorkerFixture();
      worker.climateTrade.purchaseBehavior = 'TIMEOUT';
      const order = worker.repository.add(buildOrder());
      await worker.useCase.execute(order.id);

      jest.spyOn(worker.repository, 'clearPurchaseMark').mockResolvedValueOnce(false);
      await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['SKIPPED']);
      expect(worker.climateTrade.requests).toHaveLength(1);
    });
  });

  describe('process that dies in every attempt', () => {
    it.each([
      ['before buying', null, 'PROCESSING_INTERRUPTED'],
      ['after requesting the purchase', new Date('2026-12-30T10:00:00Z'), 'PURCHASE_OUTCOME_UNKNOWN'],
    ])('ends in contingency: %s', async (_name, purchaseRequestedAt, errorCode) => {
      const worker = createWorkerFixture();
      const order = worker.repository.add(buildOrder({ status: 'PROCESSING', purchaseRequestedAt }));
      order.stepAttempts = 5;

      await expect(worker.useCase.execute(order.id)).resolves.toBe('FAILED');
      expect(worker.climateTrade.requests).toHaveLength(0);
      expect(worker.repository.contingencies).toEqual([
        expect.objectContaining({ errorCode, attempts: 5 }),
      ]);
    });
  });
});
