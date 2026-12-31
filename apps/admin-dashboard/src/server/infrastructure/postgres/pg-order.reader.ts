import type { Pool } from 'pg';

import { maskEmail } from '../../../lib/format';
import type {
  AccountsOverview,
  MerchantBalance,
  MerchantOption,
  MonthTotals,
  OrderDetail,
  OrderListQuery,
  OrderPage,
  OrderReader,
  OrderScope,
  OrderSummary,
} from '../../application/ports/order.reader';
import { toCertificate } from '../../domain/certificate';
import { toFailureCause } from '../../domain/failure-cause';
import type { EmailStatus, OrderGroup } from '../../domain/order-state';
import { exactTimeSql, onlyRow, takePage, toNumber } from './rows';

const TOP_DEBTORS = 5;

/** Same rule for lists, totals and filters. See `ORDER_GROUPS`. */
const GROUP_SQL = `
  CASE
    WHEN c.status = 'FAILED' OR c.email_status = 'FAILED' THEN 'error'
    WHEN c.status = 'COMPLETED' THEN 'completada'
    WHEN c.status = 'PROCESSING' THEN 'procesando'
    ELSE 'pendiente'
  END`;

const SUMMARY_COLUMNS = `
  c.id, c.external_order_id, m.name AS merchant_name,
  c.customer_first_name, c.customer_last_name, c.customer_email,
  c.bonos_quantity, c.cost_merchant_cop, c.kg_co2_offset, c.certificate_url, c.is_test,
  ${GROUP_SQL} AS order_group, c.created_at,
  ${exactTimeSql('c.created_at')} AS exact_created_at`;

/** PostgreSQL sends BIGINT and NUMERIC as text. */
interface OrderRow {
  readonly id: string;
  readonly external_order_id: string;
  readonly merchant_name: string;
  readonly customer_first_name: string;
  readonly customer_last_name: string;
  readonly customer_email: string;
  readonly bonos_quantity: number;
  readonly cost_merchant_cop: string;
  readonly kg_co2_offset: string | null;
  readonly certificate_url: string | null;
  readonly is_test: boolean;
  readonly order_group: OrderGroup;
  readonly created_at: Date;
}

interface SummaryRow extends OrderRow {
  readonly exact_created_at: string;
}

interface DetailRow extends OrderRow {
  readonly certificate_language: 'es' | 'en';
  readonly amount_customer_cop: string;
  readonly fx_rate: string | null;
  readonly project_name: string;
  readonly vintage_year: number | null;
  readonly climatetrade_tx_id: string | null;
  readonly climatetrade_cost_amount: string | null;
  readonly climatetrade_cost_currency: string | null;
  readonly status: string;
  readonly email_status: EmailStatus;
  readonly retry_count: number;
  readonly last_error: string | null;
  readonly failure_id: string | null;
  readonly request_payload: unknown;
  readonly updated_at: Date;
}

interface TotalsRow {
  readonly bonos: string;
  readonly kg: string;
  readonly value_cop: string;
  readonly completada: string;
  readonly procesando: string;
  readonly pendiente: string;
  readonly error: string;
}

interface OverviewRow {
  readonly merchant_count: string;
  readonly active: string;
  readonly suspended: string;
  readonly debt_cop: string;
  readonly unresolved: string;
}

function toSummary(row: SummaryRow): OrderSummary {
  return {
    id: row.id,
    externalOrderId: row.external_order_id,
    merchantName: row.merchant_name,
    customerName: `${row.customer_first_name} ${row.customer_last_name}`,
    maskedEmail: maskEmail(row.customer_email),
    bonos: row.bonos_quantity,
    costMerchantCop: Number(row.cost_merchant_cop),
    kgCo2: toNumber(row.kg_co2_offset),
    group: row.order_group,
    isTest: row.is_test,
    certificate: toCertificate(row.certificate_url, row.is_test),
    createdAt: row.created_at,
  };
}

function toPage(rows: readonly SummaryRow[], limit: number): OrderPage {
  const { visible, next } = takePage(rows, limit);
  return { orders: visible.map(toSummary), next };
}

function startsWith(text: string): string {
  return `${text.replace(/[\\%_]/g, '\\$&')}%`;
}

export class PgOrderReader implements OrderReader {
  public constructor(private readonly pool: Pool) {}

  public async monthTotals({ isTest, range, merchantCode }: OrderScope): Promise<MonthTotals> {
    const result = await this.pool.query<TotalsRow>(
      `
        SELECT
          coalesce(sum(o.bonos_quantity) FILTER (WHERE o.is_purchased), 0) AS bonos,
          coalesce(sum(o.kg_co2_offset) FILTER (WHERE o.is_purchased), 0) AS kg,
          coalesce(sum(o.cost_merchant_cop) FILTER (WHERE o.is_purchased), 0) AS value_cop,
          count(*) FILTER (WHERE o.order_group = 'completada') AS completada,
          count(*) FILTER (WHERE o.order_group = 'procesando') AS procesando,
          count(*) FILTER (WHERE o.order_group = 'pendiente') AS pendiente,
          count(*) FILTER (WHERE o.order_group = 'error') AS error
        FROM (
          SELECT c.bonos_quantity, c.kg_co2_offset, c.cost_merchant_cop,
                 c.status = 'COMPLETED' AS is_purchased, ${GROUP_SQL} AS order_group
          FROM compensations c
          WHERE c.is_test = $1 AND c.created_at >= $2 AND c.created_at < $3
            AND ($4::text IS NULL OR c.merchant_id = (SELECT id FROM merchants WHERE code = $4))
        ) o
      `,
      [isTest, range.from, range.to, merchantCode],
    );
    const row = onlyRow(result.rows);
    return {
      bonos: Number(row.bonos),
      kgCo2: Number(row.kg),
      valueCop: Number(row.value_cop),
      orders: {
        completada: Number(row.completada),
        procesando: Number(row.procesando),
        pendiente: Number(row.pendiente),
        error: Number(row.error),
      },
    };
  }

  public async accountsOverview(): Promise<AccountsOverview> {
    const [overview, debtors] = await Promise.all([
      this.pool.query<OverviewRow>(`
        SELECT
          count(*) AS merchant_count,
          count(*) FILTER (WHERE status = 'ACTIVE') AS active,
          count(*) FILTER (WHERE status = 'SUSPENDED') AS suspended,
          coalesce(sum(greatest(current_balance_cop, 0)), 0) AS debt_cop,
          (SELECT count(*) FROM dlq_events WHERE NOT is_resolved) AS unresolved
        FROM merchants
      `),
      this.pool.query<{ code: string; name: string; balance_cop: string }>(
        `SELECT code, name, current_balance_cop AS balance_cop FROM merchants
         WHERE current_balance_cop > 0
         ORDER BY current_balance_cop DESC, name LIMIT $1`,
        [TOP_DEBTORS],
      ),
    ]);
    const row = onlyRow(overview.rows);
    return {
      merchantCount: Number(row.merchant_count),
      activeMerchants: Number(row.active),
      suspendedMerchants: Number(row.suspended),
      debtCop: Number(row.debt_cop),
      unresolvedFailures: Number(row.unresolved),
      topDebtors: debtors.rows.map(
        ({ code, name, balance_cop }): MerchantBalance => ({
          code,
          name,
          balanceCop: Number(balance_cop),
        }),
      ),
    };
  }

  public async list(query: OrderListQuery): Promise<OrderPage> {
    const result = await this.pool.query<SummaryRow>(
      `
        SELECT ${SUMMARY_COLUMNS}
        FROM compensations c
        INNER JOIN merchants m ON m.id = c.merchant_id
        WHERE c.is_test = $1 AND c.created_at >= $2 AND c.created_at < $3
          AND ($4::text IS NULL OR c.merchant_id = (SELECT id FROM merchants WHERE code = $4))
          AND ($5::text IS NULL OR ${GROUP_SQL} = $5)
          AND ($6::timestamptz IS NULL OR (c.created_at, c.id) < ($6::timestamptz, $7::uuid))
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT $8
      `,
      [
        query.isTest,
        query.range.from,
        query.range.to,
        query.merchantCode,
        query.group,
        query.after?.createdAt ?? null,
        query.after?.id ?? null,
        query.limit + 1,
      ],
    );
    return toPage(result.rows, query.limit);
  }

  public async search(text: string, limit: number): Promise<OrderPage> {
    // Order numbers are often copied by hand, so upper case is tried too.
    const [condition, values] = text.includes('@')
      ? ['lower(c.customer_email) = lower($2)', [text]]
      : [
          `c.external_order_id LIKE $2 OR c.external_order_id LIKE $3
           OR c.climatetrade_tx_id LIKE $2 OR c.climatetrade_tx_id LIKE $3`,
          [startsWith(text), startsWith(text.toUpperCase())],
        ];
    const result = await this.pool.query<SummaryRow>(
      `
        SELECT ${SUMMARY_COLUMNS}
        FROM compensations c
        INNER JOIN merchants m ON m.id = c.merchant_id
        WHERE ${condition}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT $1
      `,
      [limit + 1, ...values],
    );
    return toPage(result.rows, limit);
  }

  public async findById(id: string): Promise<OrderDetail | null> {
    const result = await this.pool.query<DetailRow>(
      `
        SELECT c.*, m.name AS merchant_name, p.name AS project_name, p.vintage_year,
               ${GROUP_SQL} AS order_group,
               (
                 SELECT d.id FROM dlq_events d
                 WHERE d.payload_raw->>'compensation_id' = c.id::text
                 ORDER BY d.created_at DESC LIMIT 1
               ) AS failure_id
        FROM compensations c
        INNER JOIN merchants m ON m.id = c.merchant_id
        INNER JOIN projects p ON p.id = c.project_id
        WHERE c.id = $1
      `,
      [id],
    );
    const row = result.rows[0];
    if (row === undefined) {
      return null;
    }
    return {
      id: row.id,
      externalOrderId: row.external_order_id,
      merchantName: row.merchant_name,
      customerName: `${row.customer_first_name} ${row.customer_last_name}`,
      customerEmail: row.customer_email,
      certificateLanguage: row.certificate_language,
      bonos: row.bonos_quantity,
      amountCustomerCop: Number(row.amount_customer_cop),
      costMerchantCop: Number(row.cost_merchant_cop),
      kgCo2: toNumber(row.kg_co2_offset),
      fxRate: toNumber(row.fx_rate),
      purchase: {
        projectName: row.project_name,
        vintageYear: row.vintage_year,
        txId: row.climatetrade_tx_id,
        cost:
          row.climatetrade_cost_amount === null || row.climatetrade_cost_currency === null
            ? null
            : {
                amount: Number(row.climatetrade_cost_amount),
                currency: row.climatetrade_cost_currency,
              },
      },
      group: row.order_group,
      isPurchased: row.status === 'COMPLETED',
      isTest: row.is_test,
      emailStatus: row.email_status,
      certificate: toCertificate(row.certificate_url, row.is_test),
      retryCount: row.retry_count,
      failure: row.last_error === null ? null : toFailureCause(row.last_error),
      failureId: row.failure_id,
      requestPayload: row.request_payload,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  public async listMerchants(): Promise<readonly MerchantOption[]> {
    const result = await this.pool.query<{ code: string; name: string }>(
      'SELECT code, name FROM merchants ORDER BY name, code',
    );
    return result.rows;
  }

  public async firstActivityDate(): Promise<Date | null> {
    // One index lookup per source. A plain `min(created_at)` would read the whole table.
    const result = await this.pool.query<{ first_date: Date | null }>(`
      SELECT least(
        (SELECT created_at FROM compensations WHERE NOT is_test ORDER BY created_at, id LIMIT 1),
        (SELECT created_at FROM compensations WHERE is_test ORDER BY created_at, id LIMIT 1),
        (SELECT created_at FROM merchant_ledger ORDER BY created_at, id LIMIT 1)
      ) AS first_date
    `);
    return onlyRow(result.rows).first_date;
  }
}
