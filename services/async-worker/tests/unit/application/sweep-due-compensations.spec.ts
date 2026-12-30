import { SweepDueCompensationsUseCase } from '../../../src/application/use-cases/sweep-due-compensations.use-case';
import { buildOrder, createWorkerFixture } from '../helpers/worker-fixture';

function createSweep(worker: ReturnType<typeof createWorkerFixture>): SweepDueCompensationsUseCase {
  return new SweepDueCompensationsUseCase({
    repository: worker.repository,
    processCompensation: worker.useCase,
    clock: worker.clock,
    logger: worker.logger,
  });
}

describe('SweepDueCompensationsUseCase', () => {
  it('takes up to 20 orders per sweep and leaves the rest for the next one', async () => {
    const worker = createWorkerFixture();
    for (let index = 0; index < 23; index += 1) {
      worker.repository.add(buildOrder());
    }
    const sweep = createSweep(worker);

    await expect(sweep.execute()).resolves.toEqual({
      claimed: 20,
      completed: 20,
      rescheduled: 0,
      failed: 0,
    });
    await expect(sweep.execute()).resolves.toMatchObject({ claimed: 3, completed: 3 });
    await expect(sweep.execute()).resolves.toMatchObject({ claimed: 0 });
  });

  it('processes 5 orders at a time', async () => {
    const worker = createWorkerFixture();
    for (let index = 0; index < 12; index += 1) {
      worker.repository.add(buildOrder());
    }
    let running = 0;
    let maxRunning = 0;
    jest.spyOn(worker.useCase, 'processReserved').mockImplementation(async () => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setImmediate(resolve));
      running -= 1;
      return 'COMPLETED';
    });

    await createSweep(worker).execute();
    expect(maxRunning).toBe(5);
  });

  it('counts each result and does not let one order stop the rest', async () => {
    const worker = createWorkerFixture();
    for (let index = 0; index < 4; index += 1) {
      worker.repository.add(buildOrder());
    }
    jest
      .spyOn(worker.useCase, 'processReserved')
      .mockRejectedValueOnce(new Error('bug'))
      .mockResolvedValueOnce('FAILED')
      .mockResolvedValueOnce('RESCHEDULED')
      .mockResolvedValueOnce('COMPLETED');

    await expect(createSweep(worker).execute()).resolves.toEqual({
      claimed: 4,
      completed: 1,
      rescheduled: 2,
      failed: 1,
    });
  });

  it('stops taking orders after 50 seconds', async () => {
    const worker = createWorkerFixture();
    for (let index = 0; index < 12; index += 1) {
      worker.repository.add(buildOrder());
    }
    jest.spyOn(worker.useCase, 'processReserved').mockImplementation(async () => {
      worker.clock.advanceMinutes(1);
      return 'COMPLETED';
    });

    await expect(createSweep(worker).execute()).resolves.toMatchObject({ claimed: 5 });
  });
});
