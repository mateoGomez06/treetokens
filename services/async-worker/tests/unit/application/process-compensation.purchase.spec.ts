import { buildOrder, createWorkerFixture } from '../helpers/worker-fixture';

describe('ProcessCompensationUseCase: purchase and debit', () => {
  it('buys once, books one debit and completes the order', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder({ bonosQuantity: 2, costMerchantCop: 1000 }));

    await expect(worker.useCase.execute(order.id)).resolves.toBe('COMPLETED');

    expect(order).toMatchObject({ status: 'COMPLETED', kgCo2Offset: 20, fxRate: 3419.64 });
    expect(order.climatetradeTxId).not.toBeNull();
    expect(worker.repository.debits).toEqual([{ compensationId: order.id, amountCop: 1000 }]);
    expect(worker.climateTrade.requests).toEqual([
      expect.objectContaining({
        reference: order.id,
        projectId: 774,
        vintageYear: 2019,
        kgCo2: 20,
        certificateLanguage: 'es',
      }),
    ]);
  });

  it('does nothing when the same notice arrives again', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder());

    await worker.useCase.execute(order.id);
    await expect(worker.useCase.execute(order.id)).resolves.toBe('SKIPPED');

    expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
    expect(worker.repository.debits).toHaveLength(1);
    expect(worker.mailer.sentCount(order.id)).toBe(1);
  });

  it('reports an order that does not exist', async () => {
    await expect(createWorkerFixture().useCase.execute('unknown')).resolves.toBe('NOT_FOUND');
  });

  it('completes a sta_test_ order without purchase, debit or email', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder({ isTest: true, bonosQuantity: 3 }));

    await expect(worker.useCase.execute(order.id)).resolves.toBe('COMPLETED');

    expect(order).toMatchObject({ status: 'COMPLETED', kgCo2Offset: 30, climatetradeTxId: null });
    expect(worker.climateTrade.requests).toHaveLength(0);
    expect(worker.repository.debits).toHaveLength(0);
    expect(worker.mailer.sent).toHaveLength(0);
  });

  it('buys without a debit when the merchant rate is 0 COP', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder({ costMerchantCop: 0 }));

    await expect(worker.useCase.execute(order.id)).resolves.toBe('COMPLETED');

    expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
    expect(worker.repository.debits).toHaveLength(0);
    expect(worker.mailer.sentCount(order.id)).toBe(1);
  });

  it('waits for the exchange rate before buying', async () => {
    const worker = createWorkerFixture();
    worker.fxRateProvider.copPerUsd = null;
    const order = worker.repository.add(buildOrder());

    await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
    expect(worker.climateTrade.requests).toHaveLength(0);
    expect(order).toMatchObject({ purchaseRequestedAt: null, retryCount: 1 });
    expect(order.lastError).toMatch(/^FX_RATE_UNAVAILABLE/);

    worker.fxRateProvider.copPerUsd = 3500;
    await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['COMPLETED']);
    expect(order.fxRate).toBe(3500);
  });

  it('never buys less than the project minimum', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(
      buildOrder({
        bonosQuantity: 1,
        project: { climatetradeProjectId: 774, vintageYear: 2019, minPurchaseKgCo2: 1000 },
      }),
    );

    await expect(worker.useCase.execute(order.id)).resolves.toBe('FAILED');
    expect(worker.climateTrade.requests).toHaveLength(0);
    expect(worker.repository.contingencies).toEqual([
      expect.objectContaining({ errorCode: 'BELOW_MIN_PURCHASE', attempts: 1 }),
    ]);
  });

  it('stops without buying when another process took the order', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder());
    jest.spyOn(worker.repository, 'beginAttempt').mockResolvedValueOnce(null);
    await expect(worker.useCase.execute(order.id)).resolves.toBe('SKIPPED');

    worker.clock.advanceMinutes(4);
    jest.spyOn(worker.repository, 'markPurchaseRequested').mockResolvedValueOnce(false);
    await expect(worker.useCase.execute(order.id)).resolves.toBe('SKIPPED');

    expect(worker.climateTrade.requests).toHaveLength(0);
  });

  it('alerts with the purchase data when it cannot be stored, and does not buy again', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder());
    worker.repository.recordPurchaseError = new Error('database down');

    await expect(worker.useCase.execute(order.id)).rejects.toThrow('database down');
    expect(worker.logger.entries).toContainEqual({
      level: 'error',
      message: 'Purchase made but not recorded',
      fields: expect.objectContaining({
        alert: true,
        compensation_id: order.id,
        climatetrade_tx_id: expect.stringMatching(/^mock-/),
      }),
    });

    worker.repository.recordPurchaseError = null;
    await expect(worker.processAfterEachWait(order.id, 1)).resolves.toEqual(['COMPLETED']);
    expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
    expect(worker.repository.debits).toHaveLength(1);
  });

  it('leaves the email for the next sweep when the purchase used up the time', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder());
    const buy = worker.climateTrade.purchase.bind(worker.climateTrade);
    jest.spyOn(worker.climateTrade, 'purchase').mockImplementationOnce(async (request) => {
      worker.clock.advanceMinutes(1.5);
      return buy(request);
    });

    await expect(worker.useCase.execute(order.id)).resolves.toBe('RESCHEDULED');
    expect(order).toMatchObject({ status: 'COMPLETED', emailStatus: 'PENDING', lockedUntil: null });

    await expect(worker.useCase.execute(order.id)).resolves.toBe('COMPLETED');
    expect(worker.climateTrade.purchaseCount(order.id)).toBe(1);
    expect(worker.mailer.sentCount(order.id)).toBe(1);
  });
});
