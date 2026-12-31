import type { Certificate } from '../../domain/certificate';
import type { FailureCause } from '../../domain/failure-cause';
import type { UtcRange } from '../../domain/month';
import type { EmailStatus, OrderGroup } from '../../domain/order-state';
import type { PageCursor } from '../../domain/page-cursor';

/** Row of a list. The buyer's email is already partly hidden. */
export interface OrderSummary {
  readonly id: string;
  readonly externalOrderId: string;
  readonly merchantName: string;
  readonly customerName: string;
  readonly maskedEmail: string;
  readonly bonos: number;
  readonly costMerchantCop: number;
  /** Null until the worker calculates it. */
  readonly kgCo2: number | null;
  readonly group: OrderGroup;
  readonly isTest: boolean;
  readonly certificate: Certificate;
  readonly createdAt: Date;
}

export interface OrderPage {
  readonly orders: readonly OrderSummary[];
  /** Null on the last page. */
  readonly next: PageCursor | null;
}

export interface OrderDetail {
  readonly id: string;
  readonly externalOrderId: string;
  readonly merchantName: string;
  readonly customerName: string;
  readonly customerEmail: string;
  readonly certificateLanguage: 'es' | 'en';
  readonly bonos: number;
  readonly amountCustomerCop: number;
  readonly costMerchantCop: number;
  readonly kgCo2: number | null;
  readonly fxRate: number | null;
  readonly purchase: {
    readonly projectName: string;
    readonly vintageYear: number | null;
    readonly txId: string | null;
    readonly cost: { readonly amount: number; readonly currency: string } | null;
  };
  readonly group: OrderGroup;
  /** True once the certificate is purchased, which is when the merchant is charged. */
  readonly isPurchased: boolean;
  readonly isTest: boolean;
  readonly emailStatus: EmailStatus;
  readonly certificate: Certificate;
  readonly retryCount: number;
  readonly failure: FailureCause | null;
  /** Last time it ended in Contingencia, solved or not. */
  readonly failureId: string | null;
  readonly requestPayload: unknown;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface OrderScope {
  readonly isTest: boolean;
  readonly range: UtcRange;
  readonly merchantCode: string | null;
}

export interface OrderListQuery extends OrderScope {
  readonly group: OrderGroup | null;
  readonly after: PageCursor | null;
  readonly limit: number;
}

export type GroupCounts = Readonly<Record<OrderGroup, number>>;

/** Bonos, kilograms and value count purchased orders only. */
export interface MonthTotals {
  readonly bonos: number;
  readonly kgCo2: number;
  readonly valueCop: number;
  readonly orders: GroupCounts;
}

export interface MerchantBalance {
  readonly code: string;
  readonly name: string;
  readonly balanceCop: number;
}

export interface AccountsOverview {
  readonly merchantCount: number;
  readonly activeMerchants: number;
  readonly suspendedMerchants: number;
  /** What merchants owe. A balance in favor of a merchant does not reduce it. */
  readonly debtCop: number;
  readonly unresolvedFailures: number;
  readonly topDebtors: readonly MerchantBalance[];
}

export interface MerchantOption {
  readonly code: string;
  readonly name: string;
}

export interface OrderReader {
  monthTotals(scope: OrderScope): Promise<MonthTotals>;
  accountsOverview(): Promise<AccountsOverview>;
  list(query: OrderListQuery): Promise<OrderPage>;
  /** Newest first, in every month, real and test. */
  search(text: string, limit: number): Promise<OrderPage>;
  findById(id: string): Promise<OrderDetail | null>;
  listMerchants(): Promise<readonly MerchantOption[]>;
  /** First order or movement of an account. Null when there are none yet. */
  firstActivityDate(): Promise<Date | null>;
}
