import type {
  CertificateLanguage,
  Compensation,
  CompensationStatus,
  EmailStatus,
  ReservedCompensation,
} from '../../domain/entities/compensation';

export interface CompensationRow {
  readonly id: string;
  readonly merchant_id: string;
  readonly external_order_id: string;
  readonly bonos_quantity: number;
  readonly cost_merchant_cop: string;
  readonly status: CompensationStatus;
  readonly email_status: EmailStatus;
  readonly customer_first_name: string;
  readonly customer_last_name: string;
  readonly certificate_language: CertificateLanguage;
  readonly is_test: boolean;
  readonly kg_co2_offset: string | null;
  readonly fx_rate: string | null;
  readonly climatetrade_tx_id: string | null;
  readonly certificate_url: string | null;
  readonly purchase_requested_at: Date | null;
  readonly climatetrade_project_id: number;
  readonly vintage_year: number | null;
  readonly min_purchase_kg_co2: number;
}

export interface ReservedCompensationRow extends CompensationRow {
  readonly reservation_token: string;
}

/** Columns of `compensations c` joined with its `projects p`. */
export const COMPENSATION_COLUMNS = `
  c.id,
  c.merchant_id,
  c.external_order_id,
  c.bonos_quantity,
  c.cost_merchant_cop,
  c.status,
  c.email_status,
  c.customer_first_name,
  c.customer_last_name,
  c.certificate_language,
  c.is_test,
  c.kg_co2_offset,
  c.fx_rate,
  c.climatetrade_tx_id,
  c.certificate_url,
  c.purchase_requested_at,
  p.climatetrade_project_id,
  p.vintage_year,
  p.min_purchase_kg_co2
`;

function toSafeInteger(value: string, columnName: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Column ${columnName} is out of the safe integer range`);
  }
  return parsed;
}

function toNullableNumber(value: string | null): number | null {
  return value === null ? null : Number(value);
}

export function mapCompensationRow(row: CompensationRow): Compensation {
  return {
    id: row.id,
    merchantId: row.merchant_id,
    externalOrderId: row.external_order_id,
    project: {
      climatetradeProjectId: row.climatetrade_project_id,
      vintageYear: row.vintage_year,
      minPurchaseKgCo2: row.min_purchase_kg_co2,
    },
    bonosQuantity: row.bonos_quantity,
    costMerchantCop: toSafeInteger(row.cost_merchant_cop, 'cost_merchant_cop'),
    status: row.status,
    emailStatus: row.email_status,
    customerFirstName: row.customer_first_name,
    customerLastName: row.customer_last_name,
    certificateLanguage: row.certificate_language,
    isTest: row.is_test,
    kgCo2Offset: toNullableNumber(row.kg_co2_offset),
    fxRate: toNullableNumber(row.fx_rate),
    climatetradeTxId: row.climatetrade_tx_id,
    certificateUrl: row.certificate_url,
    purchaseRequestedAt: row.purchase_requested_at,
  };
}

export function mapReservedRow(row: ReservedCompensationRow): ReservedCompensation {
  return { ...mapCompensationRow(row), reservationToken: row.reservation_token };
}
