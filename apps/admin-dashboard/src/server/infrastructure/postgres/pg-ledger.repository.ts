import type { Pool, PoolClient } from 'pg';

import type {
  AccountStatement,
  LedgerEntry,
  LedgerListQuery,
  LedgerPage,
  LedgerRepository,
  LedgerScope,
  NewAdjustment,
  NewPayment,
  RegisterResult,
} from '../../application/ports/ledger.repository';
import { exceedsDebt, type LedgerKind, type LedgerSide } from '../../domain/ledger';
import type { UtcRange } from '../../domain/month';
import { runInTransaction } from './database';
import { exactTimeSql, onlyRow, takePage } from './rows';

/** Same rule as the trigger that keeps the balance. */
const SIDE_SQL = `
  CASE
    WHEN l.entry_type = 'CREDIT_PAYMENT' THEN 'CREDIT'
    WHEN l.entry_type = 'ADJUSTMENT' AND l.metadata->>'direction' = 'CREDIT' THEN 'CREDIT'
    ELSE 'DEBIT'
  END`;

const KIND_SQL = `
  CASE l.entry_type
    WHEN 'DEBIT_OFFSET' THEN 'CHARGE'
    WHEN 'CREDIT_PAYMENT' THEN 'PAYMENT'
    ELSE 'ADJUSTMENT'
  END`;

const ENTRY_COLUMNS = `
  l.id, ${KIND_SQL} AS kind, ${SIDE_SQL} AS side, l.amount_cop, l.reference_id,
  l.metadata->>'external_order_id' AS external_order_id, l.metadata->>'reason' AS reason,
  l.created_at, ${exactTimeSql('l.created_at')} AS exact_created_at,
  m.name AS merchant_name, u.email AS registered_by`;

const ENTRY_TABLES = `
  merchant_ledger l
  INNER JOIN merchants m ON m.id = l.merchant_id
  LEFT JOIN users u ON u.id::text = l.metadata->>'registered_by'`;

const SCOPE_SQL = `
  l.created_at >= $1 AND l.created_at < $2
  AND ($3::text IS NULL OR l.merchant_id = (SELECT id FROM merchants WHERE code = $3))`;

const ENTRY_TYPES = { PAYMENT: 'CREDIT_PAYMENT', ADJUSTMENT: 'ADJUSTMENT' } as const;
const AUDIT_ACTIONS = { PAYMENT: 'ledger.payment', ADJUSTMENT: 'ledger.adjustment' } as const;

/** PostgreSQL sends BIGINT and its sums as text. */
interface StatementRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly opening: string;
  readonly charges: string;
  readonly payments: string;
  readonly adjustments: string;
  readonly movement_count: string;
  readonly balance: string;
  readonly total: string;
}

interface EntryRow {
  readonly id: string;
  readonly kind: LedgerKind;
  readonly side: LedgerSide;
  readonly amount_cop: string;
  readonly reference_id: string;
  readonly external_order_id: string | null;
  readonly reason: string | null;
  readonly created_at: Date;
  readonly exact_created_at: string;
  readonly merchant_name: string;
  readonly registered_by: string | null;
}

function toStatement(row: StatementRow): AccountStatement {
  const openingCop = Number(row.opening);
  const chargesCop = Number(row.charges);
  const paymentsCop = Number(row.payments);
  const adjustmentsCop = Number(row.adjustments);
  const balanceCop = Number(row.balance);
  return {
    merchantId: row.id,
    code: row.code,
    name: row.name,
    openingCop,
    chargesCop,
    paymentsCop,
    adjustmentsCop,
    closingCop: openingCop + chargesCop - paymentsCop + adjustmentsCop,
    movementCount: Number(row.movement_count),
    balanceCop,
    discrepancyCop: balanceCop - Number(row.total),
  };
}

/** The worker books each charge with the id of the order, and its number in the metadata. */
function toEntry(row: EntryRow): LedgerEntry {
  return {
    id: row.id,
    kind: row.kind,
    side: row.side,
    amountCop: Number(row.amount_cop),
    merchantName: row.merchant_name,
    reference: row.external_order_id ?? row.reference_id,
    orderId: row.external_order_id === null ? null : row.reference_id,
    reason: row.reason,
    registeredBy: row.registered_by,
    createdAt: row.created_at,
  };
}

async function findByReference(
  client: PoolClient,
  { merchantId, kind, reference }: NewPayment | NewAdjustment,
): Promise<LedgerEntry | null> {
  const result = await client.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM ${ENTRY_TABLES}
     WHERE l.merchant_id = $1 AND l.entry_type = $2
       AND upper(btrim(l.reference_id)) = upper(btrim($3::text))`,
    [merchantId, ENTRY_TYPES[kind], reference],
  );
  const row = result.rows[0];
  return row === undefined ? null : toEntry(row);
}

export class PgLedgerRepository implements LedgerRepository {
  public constructor(private readonly pool: Pool) {}

  /**
   * Adds the movements instead of reading `resulting_balance_cop`: two almost simultaneous
   * ones may be dated in a different order from the one in which they changed the balance.
   */
  public async listStatements({ from, to }: UtcRange): Promise<readonly AccountStatement[]> {
    const result = await this.pool.query<StatementRow>(
      `
        SELECT m.id, m.code, m.name, m.current_balance_cop AS balance,
               coalesce(t.opening, 0) AS opening, coalesce(t.charges, 0) AS charges,
               coalesce(t.payments, 0) AS payments, coalesce(t.adjustments, 0) AS adjustments,
               coalesce(t.movement_count, 0) AS movement_count, coalesce(t.total, 0) AS total
        FROM merchants m
        LEFT JOIN (
          SELECT e.merchant_id,
                 sum(e.signed_cop) FILTER (WHERE e.created_at < $1) AS opening,
                 sum(e.amount_cop) FILTER (WHERE e.in_month AND e.kind = 'CHARGE') AS charges,
                 sum(e.amount_cop) FILTER (WHERE e.in_month AND e.kind = 'PAYMENT') AS payments,
                 sum(e.signed_cop) FILTER (WHERE e.in_month AND e.kind = 'ADJUSTMENT') AS adjustments,
                 count(*) FILTER (WHERE e.in_month) AS movement_count,
                 sum(e.signed_cop) AS total
          FROM (
            SELECT l.merchant_id, l.created_at, l.amount_cop, ${KIND_SQL} AS kind,
                   CASE ${SIDE_SQL} WHEN 'DEBIT' THEN l.amount_cop ELSE -l.amount_cop END AS signed_cop,
                   l.created_at >= $1 AND l.created_at < $2 AS in_month
            FROM merchant_ledger l
          ) e
          GROUP BY e.merchant_id
        ) t ON t.merchant_id = m.id
        ORDER BY m.name, m.code
      `,
      [from, to],
    );
    return result.rows.map(toStatement);
  }

  public async list({ range, merchantCode, after, limit }: LedgerListQuery): Promise<LedgerPage> {
    const result = await this.pool.query<EntryRow>(
      `
        SELECT ${ENTRY_COLUMNS}
        FROM ${ENTRY_TABLES}
        WHERE ${SCOPE_SQL}
          AND ($4::timestamptz IS NULL OR (l.created_at, l.id) < ($4::timestamptz, $5::uuid))
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT $6
      `,
      [range.from, range.to, merchantCode, after?.createdAt ?? null, after?.id ?? null, limit + 1],
    );
    const { visible, next } = takePage(result.rows, limit);
    return { entries: visible.map(toEntry), next };
  }

  public async listAll({ range, merchantCode }: LedgerScope): Promise<readonly LedgerEntry[]> {
    const result = await this.pool.query<EntryRow>(
      `SELECT ${ENTRY_COLUMNS} FROM ${ENTRY_TABLES} WHERE ${SCOPE_SQL} ORDER BY l.created_at, l.id`,
      [range.from, range.to, merchantCode],
    );
    return result.rows.map(toEntry);
  }

  /**
   * Every movement of a merchant waits for its row, also those of the worker, so what is
   * checked here is still true when it is written. `ON CONFLICT DO NOTHING` must not replace
   * these checks: the trigger would change the balance without leaving a movement.
   */
  public async register(movement: NewPayment | NewAdjustment): Promise<RegisterResult> {
    const { kind, merchantId, userId, amountCop, reference, acceptsCredit } = movement;
    const side = kind === 'PAYMENT' ? 'CREDIT' : movement.side;
    const details =
      kind === 'PAYMENT' ? {} : { direction: movement.side, reason: movement.reason };

    return runInTransaction(this.pool, async (client): Promise<RegisterResult> => {
      const locked = await client.query<{ name: string; balance: string }>(
        `SELECT name, current_balance_cop AS balance FROM merchants WHERE id = $1 FOR UPDATE`,
        [merchantId],
      );
      const merchant = locked.rows[0];
      if (merchant === undefined) {
        return { kind: 'MERCHANT_NOT_FOUND' };
      }
      const existing = await findByReference(client, movement);
      if (existing !== null) {
        return { kind: 'DUPLICATE_REFERENCE', existing };
      }
      const previousCop = Number(merchant.balance);
      if (!acceptsCredit && exceedsDebt(previousCop, side, amountCop)) {
        return { kind: 'EXCEEDS_DEBT', balanceCop: previousCop };
      }

      const inserted = await client.query<{ id: string; balance: string }>(
        `INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id, metadata)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         RETURNING id, resulting_balance_cop AS balance`,
        [
          merchantId,
          ENTRY_TYPES[kind],
          amountCop,
          reference,
          JSON.stringify({ ...details, registered_by: userId }),
        ],
      );
      const { id, balance } = onlyRow(inserted.rows);
      const balanceCop = Number(balance);
      // The reference and the reason stay in the movement: a person wrote them.
      await client.query(
        `INSERT INTO admin_audit_log (user_id, action, entity_type, entity_id, changes)
         VALUES ($1, $2, 'ledger', $3, $4::jsonb)`,
        [
          userId,
          AUDIT_ACTIONS[kind],
          id,
          JSON.stringify({
            merchant_id: merchantId,
            direction: side,
            amount_cop: amountCop,
            previous_balance_cop: previousCop,
            resulting_balance_cop: balanceCop,
          }),
        ],
      );
      return { kind: 'REGISTERED', merchantName: merchant.name, balanceCop };
    });
  }
}
