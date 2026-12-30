import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client, Pool } from 'pg';

const DATABASE_SCRIPTS_DIR = join(__dirname, '../../../../../database');

/** Port of the `treetokens-pre` container described in the spec 003 quickstart. */
const DEFAULT_TEST_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5433/treetokens_worker_test';

/** Databases with this name are dropped and created again on every run. */
const TEST_DATABASE_NAME = /^treetokens_worker_test(_[a-z]+)?$/;

const MIN_SERVER_VERSION = 180_000;

export interface NewOrder {
  readonly bonosQuantity?: number;
  readonly isTest?: boolean;
  readonly customerFirstName?: string;
  readonly language?: 'es' | 'en';
  /** Orders newer than 60 s are left to the Pub/Sub notice. */
  readonly ageMinutes?: number;
}

export interface OrderState {
  readonly status: string;
  readonly email_status: string;
  readonly kg_co2_offset: string | null;
  readonly fx_rate: string | null;
  readonly climatetrade_tx_id: string | null;
  readonly certificate_url: string | null;
  readonly brevo_message_id: string | null;
  readonly purchase_requested_at: Date | null;
  readonly step_attempts: number;
  readonly retry_count: number;
  readonly next_attempt_at: Date | null;
  readonly locked_until: Date | null;
  readonly last_error: string | null;
}

export interface DlqRow {
  readonly id: string;
  readonly merchant_id: string | null;
  readonly order_id: string | null;
  readonly payload_raw: Record<string, unknown>;
  readonly error_code: string;
  readonly error_stack: string | null;
  readonly retry_count: number;
  readonly is_resolved: boolean;
  readonly resolved_by: string | null;
}

export interface AuditRow {
  readonly email: string;
  readonly action: string;
  readonly entity_type: string;
  readonly changes: Record<string, unknown>;
}

export const BUYER_EMAIL = 'comprador.real@example.com';

export class TestDatabase {
  public readonly pool: Pool;
  public readonly url: string;

  private constructor(url: string) {
    this.url = url;
    this.pool = new Pool({ connectionString: url, max: 10 });
  }

  /** Creates an exclusive database for the suite. Refuses any name that is not a test one. */
  public static async create(suite: string): Promise<TestDatabase> {
    const url = new URL(process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL);
    const name = `${url.pathname.slice(1)}_${suite}`;
    if (!TEST_DATABASE_NAME.test(name)) {
      throw new Error(
        `TEST_DATABASE_URL must point to 'treetokens_worker_test', not to '${url.pathname.slice(1)}'`,
      );
    }

    const adminUrl = new URL(url);
    adminUrl.pathname = '/postgres';
    const admin = new Client({ connectionString: adminUrl.toString() });
    try {
      await admin.connect();
    } catch (error: unknown) {
      throw new Error(
        `PostgreSQL 18 is not reachable at ${url.host}. Start the container from the quickstart ` +
          'or set TEST_DATABASE_URL.',
        { cause: error },
      );
    }
    try {
      const version = await admin.query<{ version: number }>(
        "SELECT current_setting('server_version_num')::int AS version",
      );
      if ((version.rows[0]?.version ?? 0) < MIN_SERVER_VERSION) {
        throw new Error('The schema needs PostgreSQL 18 or later (uuidv7)');
      }
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.query(`CREATE DATABASE ${name}`);
      await admin.query(`ALTER DATABASE ${name} SET app.stage = 'preproduction'`);
    } finally {
      await admin.end();
    }

    url.pathname = `/${name}`;
    const database = new TestDatabase(url.toString());
    for (const script of ['ddl.sql', 'seed.sql']) {
      await database.pool.query(await readFile(join(DATABASE_SCRIPTS_DIR, script), 'utf8'));
    }
    return database;
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }

  public async createMerchant(costPerOffsetCop = 500): Promise<string> {
    const result = await this.pool.query<{ id: string }>(
      `INSERT INTO merchants (code, name, contact_email, cost_per_offset_cop)
       VALUES ($1, 'Comercio de prueba', 'comercio@example.com', $2) RETURNING id`,
      [`test-${randomUUID()}`, costPerOffsetCop],
    );
    return this.first(result.rows).id;
  }

  public async createOrder(merchantId: string, order: NewOrder = {}): Promise<string> {
    const bonos = order.bonosQuantity ?? 1;
    const result = await this.pool.query<{ id: string }>(
      `INSERT INTO compensations (
         merchant_id, external_order_id, project_id, bonos_quantity, amount_customer_cop,
         cost_merchant_cop, customer_email, customer_first_name, customer_last_name,
         certificate_language, payload_hash, request_payload, is_test, created_at
       )
       SELECT m.id, $2, p.id, $3::int, $3::int * m.cost_per_offset_cop, $3::int * m.cost_per_offset_cop,
              $4, $5, 'Gómez', $6, 'hash', $7::jsonb, $8,
              clock_timestamp() - $9::float8 * INTERVAL '1 minute'
       FROM merchants m, projects p
       WHERE m.id = $1 AND p.climatetrade_project_id = 774 AND p.vintage_year = 2019
       RETURNING id`,
      [
        merchantId,
        `ORD-${randomUUID()}`,
        bonos,
        BUYER_EMAIL,
        order.customerFirstName ?? 'María',
        order.language ?? 'es',
        JSON.stringify({ bonos_quantity: bonos }),
        order.isTest ?? false,
        order.ageMinutes ?? 5,
      ],
    );
    return this.first(result.rows).id;
  }

  public async orderState(id: string): Promise<OrderState> {
    const result = await this.pool.query<OrderState>('SELECT * FROM compensations WHERE id = $1', [
      id,
    ]);
    return this.first(result.rows);
  }

  public async balance(merchantId: string): Promise<number> {
    const result = await this.pool.query<{ balance: string }>(
      'SELECT current_balance_cop AS balance FROM merchants WHERE id = $1',
      [merchantId],
    );
    return Number(this.first(result.rows).balance);
  }

  public async debitCount(merchantId: string): Promise<number> {
    return this.count(
      "SELECT count(*) FROM merchant_ledger WHERE merchant_id = $1 AND entry_type = 'DEBIT_OFFSET'",
      [merchantId],
    );
  }

  /** Merchants whose balance does not match the sum of their entries. Must always be 0. */
  public async balanceDiscrepancies(): Promise<number> {
    return this.count('SELECT count(*) FROM v_merchant_balance_audit WHERE discrepancy_cop <> 0', []);
  }

  public async dlqEvents(compensationId: string): Promise<readonly DlqRow[]> {
    const result = await this.pool.query<DlqRow>(
      `SELECT * FROM dlq_events WHERE payload_raw->>'compensation_id' = $1 ORDER BY created_at`,
      [compensationId],
    );
    return result.rows;
  }

  /** Changes registered under the name of a person of the STA team. */
  public async auditOf(dlqEventId: string): Promise<readonly AuditRow[]> {
    const result = await this.pool.query<AuditRow>(
      `SELECT u.email, a.action, a.entity_type, a.changes
       FROM admin_audit_log a INNER JOIN users u ON u.id = a.user_id
       WHERE a.entity_id = $1`,
      [dlqEventId],
    );
    return result.rows;
  }

  public async invalidNotices(): Promise<readonly DlqRow[]> {
    const result = await this.pool.query<DlqRow>(
      "SELECT * FROM dlq_events WHERE error_code = 'INVALID_EVENT' ORDER BY created_at",
    );
    return result.rows;
  }

  /** Same effect as waiting: every date the worker compares with the current time moves back. */
  public async advanceClock(minutes: number): Promise<void> {
    await this.pool.query(
      `UPDATE compensations
       SET created_at = created_at - $1::float8 * INTERVAL '1 minute',
           next_attempt_at = next_attempt_at - $1::float8 * INTERVAL '1 minute',
           locked_until = locked_until - $1::float8 * INTERVAL '1 minute',
           purchase_requested_at = purchase_requested_at - $1::float8 * INTERVAL '1 minute'`,
      [minutes],
    );
  }

  private async count(sql: string, params: readonly unknown[]): Promise<number> {
    const result = await this.pool.query<{ count: string }>(sql, [...params]);
    return Number(this.first(result.rows).count);
  }

  private first<T>(rows: readonly T[]): T {
    const row = rows[0];
    if (row === undefined) {
      throw new Error('The query returned no rows');
    }
    return row;
  }
}
