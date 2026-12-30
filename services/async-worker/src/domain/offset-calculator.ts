/** Fixed by STA on 2026-12-30: one bono always offsets 10 kg, whatever the price or the exchange rate. */
export const KG_CO2_PER_BONO = 10;

const KG_PER_TON = 1000;

export function calculateKgCo2(bonosQuantity: number): number {
  if (!Number.isSafeInteger(bonosQuantity) || bonosQuantity < 1) {
    throw new RangeError(`bonosQuantity must be a positive integer, got ${String(bonosQuantity)}`);
  }
  return bonosQuantity * KG_CO2_PER_BONO;
}

/**
 * A single division of two integers is correctly rounded, so the result serializes
 * as the exact decimal (30 kg -> 0.03). Do not replace it with a sum or a product.
 */
export function kgToTons(kgCo2: number): number {
  return kgCo2 / KG_PER_TON;
}

export function meetsMinimumPurchase(kgCo2: number, minPurchaseKgCo2: number): boolean {
  return kgCo2 >= minPurchaseKgCo2;
}
