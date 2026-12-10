export type CompensationStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type EmailStatus = 'PENDING' | 'SENT' | 'FAILED';

export type CertificateLanguage = 'es' | 'en';

export interface CompensationCustomerDto {
  readonly first_name: string;
  readonly last_name: string;
  readonly email: string;
  readonly country?: string | undefined;
}

export interface CompensationRequestDto {
  readonly external_order_id: string;
  readonly amount_customer_cop: number;
  readonly bonos_quantity: number;
  readonly certificate_language: CertificateLanguage;
  readonly customer: CompensationCustomerDto;
}

export interface CompensationRecord {
  readonly id: string;
  readonly merchantId: string;
  readonly externalOrderId: string;
  readonly projectId: string;
  readonly bonosQuantity: number;
  readonly amountCustomerCop: number;
  readonly costMerchantCop: number;
  readonly currency: string;
  readonly fxRate: number | null;
  readonly kgCo2Offset: number | null;
  readonly status: CompensationStatus;
  readonly emailStatus: EmailStatus;
  readonly customerEmail: string;
  readonly customerFirstName: string;
  readonly customerLastName: string;
  readonly certificateLanguage: CertificateLanguage;
  readonly payloadHash: string;
  readonly requestPayload: CompensationRequestDto;
  readonly isTest: boolean;
  readonly certificateUrl: string | null;
  readonly publishedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateCompensationInput {
  readonly merchantId: string;
  readonly externalOrderId: string;
  readonly projectId: string;
  readonly bonosQuantity: number;
  readonly amountCustomerCop: number;
  readonly costMerchantCop: number;
  readonly customerEmail: string;
  readonly customerFirstName: string;
  readonly customerLastName: string;
  readonly certificateLanguage: CertificateLanguage;
  readonly payloadHash: string;
  readonly requestPayload: CompensationRequestDto;
  readonly isTest: boolean;
}

export interface CompensationHttpResponse {
  readonly compensation_id: string;
  readonly external_order_id: string;
  readonly status: CompensationStatus;
  readonly email_status: EmailStatus;
  readonly is_test: boolean;
  readonly bonos_quantity: number;
  readonly amount_customer_cop: number;
  readonly cost_merchant_cop: number;
  readonly currency: string;
  readonly certificate_language: CertificateLanguage;
  readonly fx_rate: number | null;
  readonly kg_co2_offset: number | null;
  readonly certificate_url: string | null;
  readonly published_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export function toCompensationHttpResponse(record: CompensationRecord): CompensationHttpResponse {
  return {
    compensation_id: record.id,
    external_order_id: record.externalOrderId,
    status: record.status,
    email_status: record.emailStatus,
    is_test: record.isTest,
    bonos_quantity: record.bonosQuantity,
    amount_customer_cop: record.amountCustomerCop,
    cost_merchant_cop: record.costMerchantCop,
    currency: record.currency,
    certificate_language: record.certificateLanguage,
    fx_rate: record.fxRate,
    kg_co2_offset: record.kgCo2Offset,
    certificate_url: record.certificateUrl,
    published_at: record.publishedAt === null ? null : record.publishedAt.toISOString(),
    created_at: record.createdAt.toISOString(),
    updated_at: record.updatedAt.toISOString(),
  };
}
