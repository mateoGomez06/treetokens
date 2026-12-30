import type { Pool } from 'pg';

import { maskEmail } from '../../../lib/format';
import type {
  ClosedFailure,
  FailureDetail,
  FailureListQuery,
  FailurePage,
  FailureRepository,
  FailureResolution,
  FailureSummary,
  PendingFailures,
} from '../../application/ports/failure.repository';
import { toFailureCause } from '../../domain/failure-cause';
import { describeStep, type FailureAction } from '../../domain/failure-state';
import { runInTransaction } from './database';
import { exactTimeSql, onlyRow, takePage, toNumber } from './rows';

const ORDER_ID_SQL = "(d.payload_raw->>'compensation_id')::uuid";

/** Same conditions the worker checks again before taking the order. */
const ACTION_SQL = `
  CASE
    WHEN d.is_resolved THEN NULL
    WHEN c.id IS NULL OR (c.status <> 'FAILED' AND c.email_status <> 'FAILED') THEN 'CLOSE'
    WHEN c.purchase_requested_at IS NOT NULL AND c.climatetrade_tx_id IS NULL THEN 'CONFIRM_PURCHASE'
    ELSE 'RETRY'
  END`;

const SUMMARY_COLUMNS = `
  d.id, d.error_code, d.payload_raw->>'step' AS step, d.retry_count, d.created_at,
  d.is_resolved, d.resolved_at, d.resolution_note, u.email AS resolved_by,
  ${ACTION_SQL} AS action, ${exactTimeSql('d.created_at')} AS exact_created_at,
  c.id AS order_id, c.external_order_id, m.name AS merchant_name,
  c.customer_first_name, c.customer_last_name, c.customer_email`;

const SUMMARY_TABLES = `
  dlq_events d
  LEFT JOIN compensations c ON c.id = ${ORDER_ID_SQL}
  LEFT JOIN merchants m ON m.id = c.merchant_id
  LEFT JOIN users u ON u.id = d.resolved_by`;

/** The order columns are all null together when there is no order. */
interface NoOrderRow {
  readonly order_id: null;
}

interface WithOrderRow {
  readonly order_id: string;
  readonly external_order_id: string;
  readonly merchant_name: string;
  readonly customer_first_name: string;
  readonly customer_last_name: string;
  readonly customer_email: string;
}

type SummaryRow = (NoOrderRow | WithOrderRow) & {
  readonly id: string;
  readonly error_code: string;
  readonly step: string | null;
  readonly retry_count: number;
  readonly created_at: Date;
  readonly exact_created_at: string;
  readonly is_resolved: boolean;
  readonly resolved_at: Date | null;
  readonly resolution_note: string | null;
  readonly resolved_by: string | null;
  readonly action: FailureAction | null;
};

type DetailRow = SummaryRow & {
  readonly bonos_quantity: number;
  readonly cost_merchant_cop: string;
  readonly project_name: string;
  readonly vintage_year: number | null;
  readonly kg_co2_offset: string | null;
  readonly purchase_requested_at: Date | null;
  readonly original_data: unknown;
};

interface PendingRow {
  readonly total: string;
  readonly retryable: string;
  readonly uncertain: string;
}

function toResolution(row: SummaryRow): FailureResolution | null {
  return row.is_resolved
    ? {
        kind: row.resolution_note === null ? 'REPROCESSED' : 'CLOSED',
        note: row.resolution_note,
        resolvedBy: row.resolved_by,
        resolvedAt: row.resolved_at,
      }
    : null;
}

function toSummary(row: SummaryRow): FailureSummary {
  return {
    id: row.id,
    cause: toFailureCause(row.error_code),
    stepName: describeStep(row.step),
    attempts: row.retry_count,
    createdAt: row.created_at,
    order:
      row.order_id === null
        ? null
        : {
            id: row.order_id,
            externalOrderId: row.external_order_id,
            merchantName: row.merchant_name,
            customerName: `${row.customer_first_name} ${row.customer_last_name}`,
            maskedEmail: maskEmail(row.customer_email),
          },
    action: row.action,
    resolution: toResolution(row),
  };
}

export class PgFailureRepository implements FailureRepository {
  public constructor(private readonly pool: Pool) {}

  public async countPending(): Promise<PendingFailures> {
    const result = await this.pool.query<PendingRow>(`
      SELECT count(*) AS total,
             count(*) FILTER (WHERE action = 'RETRY') AS retryable,
             count(*) FILTER (WHERE action = 'CONFIRM_PURCHASE') AS uncertain
      FROM (
        SELECT ${ACTION_SQL} AS action
        FROM dlq_events d
        LEFT JOIN compensations c ON c.id = ${ORDER_ID_SQL}
        WHERE d.is_resolved = false
      ) pending
    `);
    const { total, retryable, uncertain } = onlyRow(result.rows);
    return { total: Number(total), retryable: Number(retryable), uncertain: Number(uncertain) };
  }

  public async list({ view, after, limit }: FailureListQuery): Promise<FailurePage> {
    const isResolved = view === 'todos' ? null : view === 'resueltos';
    const result = await this.pool.query<SummaryRow>(
      `
        SELECT ${SUMMARY_COLUMNS}
        FROM ${SUMMARY_TABLES}
        WHERE ($1::boolean IS NULL OR d.is_resolved = $1)
          AND ($2::timestamptz IS NULL OR (d.created_at, d.id) < ($2::timestamptz, $3::uuid))
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT $4
      `,
      [isResolved, after?.createdAt ?? null, after?.id ?? null, limit + 1],
    );
    const { visible, next } = takePage(result.rows, limit);
    return { failures: visible.map(toSummary), next };
  }

  public async findById(id: string): Promise<FailureDetail | null> {
    // A notice without order is kept whole. With an order, the rest of the payload is internal.
    const result = await this.pool.query<DetailRow>(
      `
        SELECT ${SUMMARY_COLUMNS},
               c.bonos_quantity, c.cost_merchant_cop, c.kg_co2_offset, c.purchase_requested_at,
               p.name AS project_name, p.vintage_year,
               coalesce(d.payload_raw->'request', d.payload_raw) AS original_data
        FROM ${SUMMARY_TABLES}
        LEFT JOIN projects p ON p.id = c.project_id
        WHERE d.id = $1
      `,
      [id],
    );
    const row = result.rows[0];
    if (row === undefined) {
      return null;
    }
    return {
      ...toSummary(row),
      purchase:
        row.order_id === null
          ? null
          : {
              customerEmail: row.customer_email,
              bonos: row.bonos_quantity,
              costMerchantCop: Number(row.cost_merchant_cop),
              projectName: row.project_name,
              vintageYear: row.vintage_year,
              kgCo2: toNumber(row.kg_co2_offset),
              requestedAt: row.purchase_requested_at,
            },
      originalData: row.original_data,
    };
  }

  public async listRetryableIds(limit: number): Promise<readonly string[]> {
    const result = await this.pool.query<{ id: string }>(
      `
        SELECT d.id
        FROM dlq_events d
        INNER JOIN compensations c ON c.id = ${ORDER_ID_SQL}
        WHERE d.is_resolved = false AND ${ACTION_SQL} = 'RETRY'
        ORDER BY d.created_at, d.id
        LIMIT $1
      `,
      [limit],
    );
    return result.rows.map(({ id }) => id);
  }

  public async close({ failureId, userId, note }: ClosedFailure): Promise<boolean> {
    return runInTransaction(this.pool, async (client) => {
      const closed = await client.query<{ order_id: string | null }>(
        `UPDATE dlq_events
         SET is_resolved = true, resolved_at = clock_timestamp(), resolved_by = $2,
             resolution_note = $3
         WHERE id = $1 AND is_resolved = false
         RETURNING payload_raw->>'compensation_id' AS order_id`,
        [failureId, userId, note],
      );
      const row = closed.rows[0];
      if (row === undefined) {
        return false;
      }
      // The reason stays in the event: a person wrote it and it could name a buyer.
      await client.query(
        `INSERT INTO admin_audit_log (user_id, action, entity_type, entity_id, changes)
         VALUES ($1, 'dlq.closed', 'dlq_event', $2, $3::jsonb)`,
        [userId, failureId, JSON.stringify({ compensation_id: row.order_id })],
      );
      return true;
    });
  }
}
