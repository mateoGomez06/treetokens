export interface FxRateProvider {
  /** COP per USD valid today in Bogotá, or null when no recent rate is available. */
  getCopPerUsd(): Promise<number | null>;
}
