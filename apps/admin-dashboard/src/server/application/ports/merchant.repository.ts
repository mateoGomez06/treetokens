import type { MerchantStatus } from '../../domain/merchant';

/** What an administrator can change. */
export interface MerchantData {
  readonly name: string;
  readonly contactEmail: string;
  readonly rateCop: number;
}

export interface MerchantSummary extends MerchantData {
  readonly id: string;
  readonly code: string;
  readonly status: MerchantStatus;
  /** What it owes. Below zero, the balance is in its favor. */
  readonly balanceCop: number;
}

export interface MerchantKey {
  readonly id: string;
  readonly apiKey: string;
  readonly isTest: boolean;
  readonly createdAt: Date;
  /** With a value, it was renewed and stops working then. */
  readonly expiresAt: Date | null;
}

export interface MerchantDetail extends MerchantSummary {
  readonly createdAt: Date;
  /** Only the ones that still work, newest first. The secret can never be read again. */
  readonly keys: readonly MerchantKey[];
}

/** The secret is already encrypted. */
export interface StoredCredential {
  readonly apiKey: string;
  readonly encryptedSecret: string;
  readonly isTest: boolean;
}

export interface NewMerchant extends MerchantData {
  readonly code: string;
  readonly userId: string;
  readonly credentials: readonly StoredCredential[];
}

export interface MerchantUpdate {
  readonly merchantId: string;
  readonly userId: string;
  readonly seen: MerchantData;
  readonly data: MerchantData;
}

export interface StatusChange {
  readonly merchantId: string;
  readonly userId: string;
  readonly seen: MerchantStatus;
  readonly status: 'ACTIVE' | 'SUSPENDED';
}

export interface KeyRenewal {
  readonly merchantId: string;
  readonly userId: string;
  /** Newest key of that kind when the person decided. Null if there was none. */
  readonly seenKeyId: string | null;
  /** The key leaked: the previous ones stop now instead of in 24 hours. */
  readonly revokesNow: boolean;
  readonly credential: StoredCredential;
}

/** Every change also writes the change log. False when someone else changed the data first. */
export interface MerchantRepository {
  list(): Promise<readonly MerchantSummary[]>;
  findById(id: string): Promise<MerchantDetail | null>;
  /** Null when the code is taken. */
  create(merchant: NewMerchant): Promise<string | null>;
  update(change: MerchantUpdate): Promise<boolean>;
  changeStatus(change: StatusChange): Promise<boolean>;
  renewKey(renewal: KeyRenewal): Promise<boolean>;
}
