import {
  calculateKgCo2,
  kgToTons,
  meetsMinimumPurchase,
} from '../../../src/domain/offset-calculator';

describe('offset calculator', () => {
  it.each([
    [1, 10],
    [3, 30],
    [250, 2500],
  ])('offsets 10 kg per bono: %i -> %i kg', (bonos, kg) => {
    expect(calculateKgCo2(bonos)).toBe(kg);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects an invalid quantity: %p', (bonos) => {
    expect(() => calculateKgCo2(bonos)).toThrow(RangeError);
  });

  it('converts to tons without rounding noise in the request body', () => {
    for (let bonos = 1; bonos <= 2000; bonos += 1) {
      const serialized = JSON.stringify(kgToTons(calculateKgCo2(bonos)));
      expect(serialized).toBe(String(Number((bonos / 100).toFixed(2))));
    }
  });

  it('compares against the project minimum, inclusive', () => {
    expect(meetsMinimumPurchase(10, 10)).toBe(true);
    expect(meetsMinimumPurchase(10, 11)).toBe(false);
  });
});
