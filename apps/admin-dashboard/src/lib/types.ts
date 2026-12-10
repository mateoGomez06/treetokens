export type MerchantStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export type CompensationStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type EmailStatus = 'PENDING' | 'SENT' | 'FAILED';

export type LedgerEntryType = 'DEBIT_OFFSET' | 'CREDIT_PAYMENT' | 'ADJUSTMENT';

export type LedgerAdjustmentDirection = 'DEBIT' | 'CREDIT';

export type UserRole =
  | 'SUPERADMIN'
  | 'STA_OPERATOR'
  | 'MERCHANT_ADMIN'
  | 'MERCHANT_VIEWER';

export type EnvironmentMode = 'PRODUCTION' | 'SANDBOX';

export type BillingPeriod = 'Dic 2026' | 'Nov 2026' | 'Oct 2026' | 'Sep 2026';

export type CertificateLanguage = 'es' | 'en';

export type ProjectCurrency = 'USD' | 'EUR';

export interface MerchantApiKey {
  id: string;
  merchantId: string;
  apiKey: string;
  secretMasked: string;
  isActive: boolean;
  isTest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Merchant {
  id: string;
  code: string;
  name: string;
  initials: string;
  avatarTone: 'forest' | 'burgundy' | 'mint' | 'sage' | 'obsidian';
  contactEmail: string;
  billingCurrency: 'COP';
  costPerOffsetCop: number;
  currentBalanceCop: number;
  monthlyBonosCount: number;
  monthlyCutCop: number;
  status: MerchantStatus;
  webhookUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  climatetradeProjectId: number;
  name: string;
  description: string;
  region: string;
  pricePerTon: number;
  priceCurrency: ProjectCurrency;
  isVintage: boolean;
  vintageYear: number | null;
  minPurchaseKgCo2: number;
  availableTonsCo2: number;
  isActive: boolean;
  isDefault: boolean;
  createdAt: string;
}

export interface AdminUser {
  id: string;
  fullName: string;
  initials: string;
  avatarTone: 'forest' | 'mint' | 'sage' | 'neutral';
  email: string;
  role: UserRole;
  merchantId: string | null;
  merchantLabel: string;
  isActive: boolean;
  createdAt: string;
}

export interface Compensation {
  id: string;
  merchantId: string;
  merchantName: string;
  merchantCode: string;
  externalOrderId: string;
  projectId: string;
  projectName: string;
  bonosQuantity: number;
  amountCustomerCop: number;
  costMerchantCop: number;
  currency: 'COP';
  fxRate: number | null;
  kgCo2Offset: number | null;
  status: CompensationStatus;
  emailStatus: EmailStatus;
  customerEmail: string;
  customerFirstName: string;
  customerLastName: string;
  certificateLanguage: CertificateLanguage;
  payloadHash: string;
  requestPayload: Record<string, unknown>;
  isTest: boolean;
  climatetradeTxId: string | null;
  climatetradeTxHash: string | null;
  climatetradeCostAmount: number | null;
  climatetradeCostCurrency: ProjectCurrency | null;
  certificateUrl: string | null;
  brevoMessageId: string | null;
  ingestLatencyMs: number;
  retryCount: number;
  lastError: string | null;
  displayTime: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  merchantId: string;
  merchantName: string;
  entryType: LedgerEntryType;
  amountCop: number;
  currency: 'COP';
  resultingBalanceCop: number;
  referenceId: string;
  direction: LedgerAdjustmentDirection;
  metadata: Record<string, string | number | boolean>;
  displayTime: string;
  createdAt: string;
}

export interface DlqEvent {
  id: string;
  merchantId: string;
  merchantName: string;
  orderId: string;
  customerName: string;
  customerEmail: string;
  bonosQuantity: number;
  amountCop: number;
  errorCode: string;
  errorTitle: string;
  errorSummary: string;
  errorStep: string;
  payloadRaw: Record<string, unknown>;
  retryCount: number;
  maxRetries: number;
  lastAttemptAgo: string;
  isResolved: boolean;
  resolvedAt: string | null;
  resolvedByName: string | null;
  displayTime: string;
  createdAt: string;
}

export interface RotatedKeyResult {
  merchantName: string;
  isTest: boolean;
  apiKey: string;
  secretPlaintext: string;
}

export interface CreatedMerchantCredentials {
  merchant: Merchant;
  liveKey: {
    apiKey: string;
    secretPlaintext: string;
  };
  sandboxKey: {
    apiKey: string;
    secretPlaintext: string;
  };
}

export interface ToastNotice {
  id: string;
  title: string;
  tone: 'success' | 'info' | 'warning';
}
