const MINUTE_MS = 60_000;

export const MAX_ATTEMPTS_PER_STEP = 5;

/** Waits after the 1st, 2nd, 3rd and 4th failed attempt. */
const BASE_DELAYS_MS = [1 * MINUTE_MS, 5 * MINUTE_MS, 15 * MINUTE_MS, 60 * MINUTE_MS] as const;

const JITTER_RATIO = 0.2;

/**
 * Time to wait before asking ClimateTrade about a purchase with no clear answer.
 * Checking too early could miss a purchase still in progress and buy it twice.
 */
export const PURCHASE_SETTLE_MS = 5 * MINUTE_MS;

export function hasAttemptsLeft(attempt: number): boolean {
  return attempt < MAX_ATTEMPTS_PER_STEP;
}

/** Wait after a failed attempt (1-based), with a random variation of ±20 %. */
export function retryDelayMs(attempt: number, random: () => number): number {
  const base = BASE_DELAYS_MS[attempt - 1];
  if (base === undefined) {
    throw new RangeError(`There is no retry after attempt ${attempt}`);
  }
  const jitter = (random() * 2 - 1) * JITTER_RATIO;
  return Math.round(base * (1 + jitter));
}
