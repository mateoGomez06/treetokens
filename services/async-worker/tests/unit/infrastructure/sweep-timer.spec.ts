import { startSweepTimer } from '../../../src/infrastructure/sweep-timer';
import { createRecordingLogger } from '../helpers/worker-fixture';

describe('startSweepTimer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('never runs two sweeps at once and waits for the last one when stopping', async () => {
    let finishSweep: () => void = () => {};
    const sweep = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finishSweep = resolve;
        }),
    );
    const timer = startSweepTimer(sweep, 1000, createRecordingLogger());

    await jest.advanceTimersByTimeAsync(3500);
    expect(sweep).toHaveBeenCalledTimes(1);
    finishSweep();
    await jest.advanceTimersByTimeAsync(1000);
    expect(sweep).toHaveBeenCalledTimes(2);

    let stopped = false;
    const stopping = timer.stop().then(() => {
      stopped = true;
    });
    await jest.advanceTimersByTimeAsync(5000);
    expect(stopped).toBe(false);
    finishSweep();
    await stopping;
    expect(sweep).toHaveBeenCalledTimes(2);
  });

  it('keeps going after a failed sweep', async () => {
    const logger = createRecordingLogger();
    const sweep = jest.fn().mockRejectedValue(new Error('database down'));
    const timer = startSweepTimer(sweep, 1000, logger);

    await jest.advanceTimersByTimeAsync(2500);
    await timer.stop();
    expect(sweep).toHaveBeenCalledTimes(2);
    expect(logger.entries).toHaveLength(2);
  });
});
