export type MerchantStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export interface MerchantAuthContext {
  readonly apiKeyId: string;
  readonly merchantId: string;
  readonly merchantCode: string;
  readonly merchantStatus: MerchantStatus;
  readonly costPerOffsetCop: number;
  readonly isTest: boolean;
  readonly secretKeyEncrypted: string;
}

export interface AuthenticatedMerchant {
  readonly apiKeyId: string;
  readonly merchantId: string;
  readonly merchantCode: string;
  readonly merchantStatus: 'ACTIVE';
  readonly costPerOffsetCop: number;
  readonly isTest: boolean;
}
