import { buildOrder, createWorkerFixture, TEST_INBOX } from '../helpers/worker-fixture';

describe('preproduction email redirect', () => {
  it('gives the STA test inbox to ClimateTrade and to the mailer', async () => {
    const worker = createWorkerFixture();
    const order = worker.repository.add(buildOrder());

    await worker.useCase.execute(order.id);

    expect(worker.climateTrade.requests.map((request) => request.customer.email)).toEqual([TEST_INBOX]);
    expect(worker.mailer.sent.map((message) => message.to)).toEqual([TEST_INBOX]);
  });

  it('asks Brevo about the test inbox when it retries', async () => {
    const worker = createWorkerFixture();
    worker.mailer.behavior = 'DOWN';
    const order = worker.repository.add(buildOrder());
    const lookup = jest.spyOn(worker.mailer, 'findSentMessageId');

    await worker.processAfterEachWait(order.id, 2);
    expect(lookup).toHaveBeenCalledWith(order.id, TEST_INBOX);
  });

  it('logs neither names nor emails', async () => {
    const worker = createWorkerFixture();
    worker.mailer.behavior = 'DOWN';
    const order = worker.repository.add(buildOrder({ customerFirstName: 'Nombre-Privado' }));

    await worker.processAfterEachWait(order.id, 5);
    expect(worker.logger.entries.length).toBeGreaterThan(0);
    expect(JSON.stringify(worker.logger.entries)).not.toMatch(/Nombre-Privado|Gómez|@/);
  });
});
