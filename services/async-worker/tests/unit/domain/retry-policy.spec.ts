import { hasAttemptsLeft, retryDelayMs } from '../../../src/domain/retry-policy';

const minutes = (ms: number): number => ms / 60_000;

describe('retry policy', () => {
  it('allows exactly 5 attempts', () => {
    expect([1, 2, 3, 4, 5].map(hasAttemptsLeft)).toEqual([true, true, true, true, false]);
  });

  it('waits 1, 5, 15 and 60 minutes', () => {
    const delays = [1, 2, 3, 4].map((attempt) => minutes(retryDelayMs(attempt, () => 0.5)));
    expect(delays).toEqual([1, 5, 15, 60]);
  });

  it('varies each wait by up to 20 % in both directions', () => {
    expect(minutes(retryDelayMs(4, () => 0))).toBe(48);
    expect(minutes(retryDelayMs(4, () => 1))).toBe(72);
  });

  it.each([0, 5])('has no wait after attempt %i', (attempt) => {
    expect(() => retryDelayMs(attempt, () => 0.5)).toThrow(RangeError);
  });
});
