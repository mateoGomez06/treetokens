import type { FxRateProvider } from '../../application/ports/fx-rate-provider';

export class MockFxRateAdapter implements FxRateProvider {
  public copPerUsd: number | null;

  public constructor(copPerUsd: number | null = 3419.64) {
    this.copPerUsd = copPerUsd;
  }

  public async getCopPerUsd(): Promise<number | null> {
    return this.copPerUsd;
  }
}
