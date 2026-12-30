import type { CertificateLanguage } from './compensation';

export interface PurchaseRequest {
  /** Compensation id. */
  readonly reference: string;
  readonly projectId: number;
  readonly vintageYear: number | null;
  readonly kgCo2: number;
  readonly certificateLanguage: CertificateLanguage;
  readonly customer: {
    readonly firstName: string;
    readonly lastName: string;
    /** In preproduction, always EMAIL_REDIRECT_TO. */
    readonly email: string;
  };
}

export interface PurchaseRecord {
  readonly txId: string;
  readonly txHashes: readonly string[];
  readonly certificateUrl: string | null;
  readonly costAmount: number;
  readonly costCurrency: string;
}

export type PurchaseResult =
  | { readonly kind: 'PURCHASED'; readonly purchase: PurchaseRecord }
  | {
      readonly kind: 'NOT_PURCHASED';
      readonly retryable: boolean;
      readonly errorCode: string;
      readonly detail: string;
    }
  | { readonly kind: 'UNKNOWN'; readonly errorCode: string; readonly detail: string };

export type PurchaseLookupResult =
  | { readonly kind: 'FOUND'; readonly purchase: PurchaseRecord }
  | { readonly kind: 'NOT_FOUND' }
  /** The purchase cannot be told apart from others with certainty: a person must review it. */
  | { readonly kind: 'UNSUPPORTED' };
