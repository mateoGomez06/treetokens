import type { Pool } from 'pg';

import type {
  CompensationIdempotencyKey,
  CompensationInsertResult,
  CompensationRepository,
} from '../../application/ports/compensation.repository';
import type {
  CertificateLanguage,
  CompensationRecord,
  CompensationRequestDto,
  CompensationStatus,
  CreateCompensationInput,
  EmailStatus,
} from '../../domain/entities/compensation';

interface ProjectIdRow {
  readonly id: string;
}

interface PublishedAtRow {
  readonly published_at: Date | string | null;
}

interface CompensationRow {
  readonly id: string;
  readonly merchant_id: string;
  readonly external_order_id: string;
  readonly project_id: string;
  readonly bonos_quantity: number;
  readonly amount_customer_cop: string | number;
  readonly cost_merchant_cop: string | number;
  readonly currency: string;
  readonly fx_rate: string | number | null;
  readonly kg_co2_offset: string | number | null;
  readonly status: CompensationStatus;
  readonly email_status: EmailStatus;
  readonly customer_email: string;
  readonly customer_first_name: string;
  readonly customer_last_name: string;
  readonly certificate_language: CertificateLanguage;
  readonly payload_hash: string;
  readonly request_payload: CompensationRequestDto;
  readonly is_test: boolean;
  readonly certificate_url: string | null;
  readonly published_at: Date | string | null;
  readonly created_at: Date | string;
  readonly updated_at: Date | string;
}

const PG_UNIQUE_VIOLATION_CODE = '23505';

function isPgErrorWithCode(error: unknown, expectedCode: string): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }
  const pgErr = error as { readonly code?: unknown };
  return pgErr.code === expectedCode;
}

function parseSafeBigInt(value: string | number, columnName: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid BIGINT value for ${columnName}: ${String(value)}`);
  }
  return parsed;
}

function parseNullableNumeric(value: string | number | null): number | null {
  if (value === null) {
    return null;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function mapCompensationRow(row: CompensationRow): CompensationRecord {
  return {
    id: row.id,
    merchantId: row.merchant_id,
    externalOrderId: row.external_order_id,
    projectId: row.project_id,
    bonosQuantity: row.bonos_quantity,
    amountCustomerCop: parseSafeBigInt(row.amount_customer_cop, 'amount_customer_cop'),
    costMerchantCop: parseSafeBigInt(row.cost_merchant_cop, 'cost_merchant_cop'),
    currency: row.currency,
    fxRate: parseNullableNumeric(row.fx_rate),
    kgCo2Offset: parseNullableNumeric(row.kg_co2_offset),
    status: row.status,
    emailStatus: row.email_status,
    customerEmail: row.customer_email,
    customerFirstName: row.customer_first_name,
    customerLastName: row.customer_last_name,
    certificateLanguage: row.certificate_language,
    payloadHash: row.payload_hash,
    requestPayload: row.request_payload,
    isTest: row.is_test,
    certificateUrl: row.certificate_url,
    publishedAt: row.published_at === null ? null : toDate(row.published_at),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

const COMPENSATION_COLUMNS = `
  id,
  merchant_id,
  external_order_id,
  project_id,
  bonos_quantity,
  amount_customer_cop,
  cost_merchant_cop,
  currency,
  fx_rate,
  kg_co2_offset,
  status,
  email_status,
  customer_email,
  customer_first_name,
  customer_last_name,
  certificate_language,
  payload_hash,
  request_payload,
  is_test,
  certificate_url,
  published_at,
  created_at,
  updated_at
`;

export class PgCompensationRepository implements CompensationRepository {
  private readonly pool: Pool;

  public constructor(pool: Pool) {
    this.pool = pool;
  }

  public async findDefaultActiveProjectId(): Promise<string | null> {
    const query = `
      SELECT id
      FROM projects
      WHERE is_active = true
      ORDER BY climatetrade_project_id ASC, vintage_year ASC NULLS LAST, created_at ASC
      LIMIT 1
    `;
    const result = await this.pool.query<ProjectIdRow>(query);
    return result.rows[0]?.id ?? null;
  }

  public async findByIdempotencyKey(
    key: CompensationIdempotencyKey,
  ): Promise<CompensationRecord | null> {
    const query = `
      SELECT ${COMPENSATION_COLUMNS}
      FROM compensations
      WHERE merchant_id = $1
        AND is_test = $2
        AND external_order_id = $3
      LIMIT 1
    `;
    const result = await this.pool.query<CompensationRow>(query, [
      key.merchantId,
      key.isTest,
      key.externalOrderId,
    ]);
    const row = result.rows[0];
    return row === undefined ? null : mapCompensationRow(row);
  }

  public async insertPending(input: CreateCompensationInput): Promise<CompensationInsertResult> {
    const query = `
      INSERT INTO compensations (
        merchant_id,
        external_order_id,
        project_id,
        bonos_quantity,
        amount_customer_cop,
        cost_merchant_cop,
        currency,
        fx_rate,
        kg_co2_offset,
        status,
        email_status,
        customer_email,
        customer_first_name,
        customer_last_name,
        certificate_language,
        payload_hash,
        request_payload,
        is_test
      ) VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        'COP',
        NULL,
        NULL,
        'PENDING',
        'PENDING',
        $7,
        $8,
        $9,
        $10,
        $11,
        $12::jsonb,
        $13
      )
      RETURNING ${COMPENSATION_COLUMNS}
    `;

    try {
      const result = await this.pool.query<CompensationRow>(query, [
        input.merchantId,
        input.externalOrderId,
        input.projectId,
        input.bonosQuantity,
        input.amountCustomerCop,
        input.costMerchantCop,
        input.customerEmail,
        input.customerFirstName,
        input.customerLastName,
        input.certificateLanguage,
        input.payloadHash,
        JSON.stringify(input.requestPayload),
        input.isTest,
      ]);

      const row = result.rows[0];
      if (row === undefined) {
        throw new Error('INSERT into compensations returned no rows.');
      }

      return {
        status: 'CREATED',
        record: mapCompensationRow(row),
      };
    } catch (error: unknown) {
      if (isPgErrorWithCode(error, PG_UNIQUE_VIOLATION_CODE)) {
        return { status: 'UNIQUE_VIOLATION' };
      }
      throw error;
    }
  }

  public async markAsPublished(compensationId: string): Promise<Date | null> {
    const query = `
      UPDATE compensations
      SET published_at = COALESCE(published_at, clock_timestamp())
      WHERE id = $1
      RETURNING published_at
    `;
    const result = await this.pool.query<PublishedAtRow>(query, [compensationId]);
    const publishedAt = result.rows[0]?.published_at;
    return publishedAt === undefined || publishedAt === null ? null : toDate(publishedAt);
  }
}
