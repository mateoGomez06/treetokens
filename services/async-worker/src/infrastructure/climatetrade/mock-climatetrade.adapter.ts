import { randomUUID } from 'node:crypto';

import type { CarbonOffsetProvider } from '../../application/ports/carbon-offset-provider';
import { ExternalServiceError } from '../../application/ports/external-service.error';
import { ERROR_CODES } from '../../domain/entities/dlq-event';
import type {
  PurchaseLookupResult,
  PurchaseRecord,
  PurchaseRequest,
  PurchaseResult,
} from '../../domain/entities/purchase';
import { kgToTons } from '../../domain/offset-calculator';

export type MockPurchaseBehavior =
  | 'OK'
  | 'DOWN'
  | 'REJECTED'
  | 'INSUFFICIENT_BALANCE'
  /** Buys, but the answer never arrives. */
  | 'LOST_RESPONSE'
  /** Does not buy, and the answer never arrives. */
  | 'TIMEOUT'
  | 'LATE_CERTIFICATE';

export type MockLookupBehavior = 'ACCURATE' | 'UNSUPPORTED' | 'DOWN';

const USD_PER_TON_WITH_FEE = 4.4 * 1.15;

/** In-memory ClimateTrade. Counts purchases by reference to prove there are no duplicates. */
export class MockClimateTradeAdapter implements CarbonOffsetProvider {
  public purchaseBehavior: MockPurchaseBehavior = 'OK';
  public lookupBehavior: MockLookupBehavior = 'ACCURATE';
  public certificatesReady = true;

  public readonly requests: PurchaseRequest[] = [];
  private readonly purchases = new Map<string, PurchaseRecord[]>();

  public purchaseCount(reference: string): number {
    return this.purchases.get(reference)?.length ?? 0;
  }

  public get totalPurchases(): number {
    return [...this.purchases.values()].reduce((total, records) => total + records.length, 0);
  }

  public async purchase(request: PurchaseRequest): Promise<PurchaseResult> {
    this.requests.push(request);
    switch (this.purchaseBehavior) {
      case 'OK':
        return { kind: 'PURCHASED', purchase: this.buy(request) };
      case 'LATE_CERTIFICATE':
        return { kind: 'PURCHASED', purchase: { ...this.buy(request), certificateUrl: null } };
      case 'LOST_RESPONSE':
        this.buy(request);
        return this.noAnswer();
      case 'TIMEOUT':
        return this.noAnswer();
      case 'DOWN':
        return this.notPurchased(true, 'CLIMATETRADE_HTTP_503', 'Service Unavailable');
      case 'REJECTED':
        return this.notPurchased(false, 'CLIMATETRADE_HTTP_400', 'Invalid project');
      case 'INSUFFICIENT_BALANCE':
        return this.notPurchased(
          true,
          ERROR_CODES.CLIMATETRADE_INSUFFICIENT_BALANCE,
          "The selected project doesn't have enough available tCO2e",
        );
    }
  }

  public async findPurchase(request: PurchaseRequest): Promise<PurchaseLookupResult> {
    if (this.lookupBehavior === 'DOWN') {
      throw new ExternalServiceError(ERROR_CODES.CLIMATETRADE_UNREACHABLE, 'Simulated outage');
    }
    if (this.lookupBehavior === 'UNSUPPORTED') {
      return { kind: 'UNSUPPORTED' };
    }
    const purchase = this.purchases.get(request.reference)?.[0];
    return purchase === undefined ? { kind: 'NOT_FOUND' } : { kind: 'FOUND', purchase };
  }

  public async fetchCertificateUrl(txId: string): Promise<string | null> {
    return this.certificatesReady ? this.certificateUrl(txId) : null;
  }

  private buy(request: PurchaseRequest): PurchaseRecord {
    const txId = `mock-${randomUUID()}`;
    const purchase: PurchaseRecord = {
      txId,
      txHashes: [`0x${randomUUID().replaceAll('-', '')}`],
      certificateUrl: this.certificateUrl(txId),
      costAmount: Number((kgToTons(request.kgCo2) * USD_PER_TON_WITH_FEE).toFixed(4)),
      costCurrency: 'USD',
    };
    this.purchases.set(request.reference, [
      ...(this.purchases.get(request.reference) ?? []),
      purchase,
    ]);
    return purchase;
  }

  private certificateUrl(txId: string): string {
    return `https://certificates.mock.invalid/${txId}.pdf`;
  }

  private noAnswer(): PurchaseResult {
    return {
      kind: 'UNKNOWN',
      errorCode: ERROR_CODES.CLIMATETRADE_TIMEOUT,
      detail: 'Simulated timeout',
    };
  }

  private notPurchased(retryable: boolean, errorCode: string, detail: string): PurchaseResult {
    return { kind: 'NOT_PURCHASED', retryable, errorCode, detail };
  }
}
