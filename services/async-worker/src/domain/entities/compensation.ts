export type CompensationStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type EmailStatus = 'PENDING' | 'SENT' | 'FAILED';

export type CertificateLanguage = 'es' | 'en';

export interface OffsetProject {
  readonly climatetradeProjectId: number;
  /** Null for projects that do not sell credits by year. */
  readonly vintageYear: number | null;
  readonly minPurchaseKgCo2: number;
}

/**
 * Order as the worker sees it. The buyer's email is left out on purpose: in
 * preproduction every email goes to the STA test inbox, so the worker never loads it.
 */
export interface Compensation {
  readonly id: string;
  readonly merchantId: string;
  readonly externalOrderId: string;
  readonly project: OffsetProject;
  readonly bonosQuantity: number;
  readonly costMerchantCop: number;
  readonly status: CompensationStatus;
  readonly emailStatus: EmailStatus;
  readonly customerFirstName: string;
  readonly customerLastName: string;
  readonly certificateLanguage: CertificateLanguage;
  readonly isTest: boolean;
  readonly kgCo2Offset: number | null;
  readonly fxRate: number | null;
  readonly climatetradeTxId: string | null;
  readonly certificateUrl: string | null;
  readonly purchaseRequestedAt: Date | null;
}

/** Proof that this process holds the order. Writes made with an expired token have no effect. */
export interface Reservation {
  readonly id: string;
  readonly reservationToken: string;
}

export interface ReservedCompensation extends Compensation, Reservation {}
