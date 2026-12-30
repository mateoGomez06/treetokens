import type {
  PurchaseLookupResult,
  PurchaseRequest,
  PurchaseResult,
} from '../../domain/entities/purchase';

export interface CarbonOffsetProvider {
  /** Never retries on its own. Any result that is not clearly a rejection must be UNKNOWN. */
  purchase(request: PurchaseRequest): Promise<PurchaseResult>;
  /** @throws ExternalServiceError when ClimateTrade cannot be queried. */
  findPurchase(request: PurchaseRequest, requestedAt: Date): Promise<PurchaseLookupResult>;
  /** Null while the certificate is not ready. @throws ExternalServiceError */
  fetchCertificateUrl(txId: string): Promise<string | null>;
}
