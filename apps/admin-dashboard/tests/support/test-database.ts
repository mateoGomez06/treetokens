import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { hash } from 'bcryptjs';
import { Client, Pool } from 'pg';

const DATABASE_SCRIPTS_DIR = join(__dirname, '../../../../database');

/** Port of the `treetokens-pre` container described in the spec 003 quickstart. */
const DEFAULT_TEST_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5433/treetokens_panel_test';

/** Databases with this name are dropped and created again on every run. */
const TEST_DATABASE_NAME = /^treetokens_panel_test_[a-z]+$/;

const MIN_SERVER_VERSION = 180_000;
/** The lowest cost bcrypt admits. Tests check the logic, not how slow the hash is. */
const FAST_COST = 4;

export interface NewOrder {
  readonly externalOrderId?: string;
  readonly bonos?: number;
  readonly status?: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  readonly emailStatus?: 'PENDING' | 'SENT' | 'FAILED';
  readonly customerEmail?: string;
  readonly customerFirstName?: string;
  readonly txId?: string;
  readonly certificateUrl?: string;
  readonly lastError?: string;
  readonly isTest?: boolean;
  readonly createdAt?: string;
  /** With a value and without `txId`, nobody knows whether the purchase was made. */
  readonly purchaseRequestedAt?: string;
}

export interface NewFailure {
  readonly errorCode?: string;
  readonly step?: 'PURCHASE' | 'UNCERTAIN_PURCHASE' | 'CERTIFICATE' | 'EMAIL';
  readonly createdAt?: string;
}

export interface NewMovement {
  readonly type: 'DEBIT_OFFSET' | 'CREDIT_PAYMENT' | 'ADJUSTMENT';
  readonly amountCop: number;
  readonly reference?: string;
  readonly metadata?: Readonly<Record<string, string>>;
  readonly createdAt?: string;
}

export interface NewUser {
  readonly email: string;
  readonly password: string;
  readonly role?: 'SUPERADMIN' | 'STA_OPERATOR' | 'MERCHANT_ADMIN' | 'MERCHANT_VIEWER';
  readonly isActive?: boolean;
}

function locate(suite: string): { readonly url: URL; readonly name: string } {
  const url = new URL(process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL);
  const name = `${url.pathname.slice(1)}_${suite}`;
  if (!TEST_DATABASE_NAME.test(name)) {
    throw new Error(`TEST_DATABASE_URL must point to 'treetokens_panel_test', not to '${name}'`);
  }
  url.pathname = `/${name}`;
  return { url, name };
}

export class TestDatabase {
  public readonly pool: Pool;

  private constructor(public readonly url: string) {
    this.pool = new Pool({ connectionString: url, max: 20 });
  }

  /** Creates an exclusive database for the suite. Refuses any name that is not a test one. */
  public static async create(suite: string): Promise<TestDatabase> {
    const { url, name } = locate(suite);
    const adminUrl = new URL(url);
    adminUrl.pathname = '/postgres';
    const admin = new Client({ connectionString: adminUrl.href });
    await admin.connect();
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

    const database = new TestDatabase(url.href);
    for (const script of ['ddl.sql', 'seed.sql']) {
      await database.pool.query(await readFile(join(DATABASE_SCRIPTS_DIR, script), 'utf8'));
    }
    return database;
  }

  /** Connects to the database that another process created for the suite. */
  public static open(suite: string): TestDatabase {
    return new TestDatabase(locate(suite).url.href);
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }

  public async createUser(user: NewUser): Promise<string> {
    return this.insert(
      `INSERT INTO users (email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [
        user.email,
        await hash(user.password, FAST_COST),
        user.role ?? 'STA_OPERATOR',
        user.isActive ?? true,
      ],
    );
  }

  public async createMerchant(
    code: string,
    name: string,
    status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' = 'ACTIVE',
  ): Promise<string> {
    return this.insert(
      `INSERT INTO merchants (code, name, contact_email, status)
       VALUES ($1, $2, 'comercio@example.com', $3) RETURNING id`,
      [code, name, status],
    );
  }

  public async createOrder(merchantCode: string, order: NewOrder = {}): Promise<string> {
    const bonos = order.bonos ?? 1;
    const status = order.status ?? 'COMPLETED';
    const isPurchased = status === 'COMPLETED';
    return this.insert(
      `INSERT INTO compensations (
         merchant_id, external_order_id, project_id, bonos_quantity, amount_customer_cop,
         cost_merchant_cop, kg_co2_offset, fx_rate, status, email_status, customer_email,
         customer_first_name, customer_last_name, payload_hash, request_payload, is_test,
         climatetrade_tx_id, climatetrade_cost_amount, climatetrade_cost_currency,
         certificate_url, last_error, created_at, purchase_requested_at
       )
       SELECT m.id, $2, p.id, $3::int, $3::int * 1000, $3::int * 500, $4, $5, $6, $7, $8,
              $9, 'Gómez', 'hash', $10::jsonb, $11, $12, $13, $14, $15, $16, $17, $18
       FROM merchants m, projects p
       WHERE m.code = $1 AND p.climatetrade_project_id = 774 AND p.vintage_year = 2019
       RETURNING id`,
      [
        merchantCode,
        order.externalOrderId ?? `ORD-${randomUUID()}`,
        bonos,
        isPurchased || order.purchaseRequestedAt !== undefined ? bonos * 10 : null,
        isPurchased ? 4012.35 : null,
        status,
        order.emailStatus ?? (isPurchased ? 'SENT' : 'PENDING'),
        order.customerEmail ?? 'comprador@example.com',
        order.customerFirstName ?? 'María',
        JSON.stringify({ bonos_quantity: bonos }),
        order.isTest ?? false,
        order.txId ?? null,
        isPurchased ? 0.05 : null,
        isPurchased ? 'USD' : null,
        order.certificateUrl ?? null,
        order.lastError ?? null,
        order.createdAt ?? new Date().toISOString(),
        order.purchaseRequestedAt ?? null,
      ],
    );
  }

  /** The same row the worker writes when it gives an order up. */
  public async createFailure(orderId: string, failure: NewFailure = {}): Promise<string> {
    return this.insert(
      `INSERT INTO dlq_events (
         merchant_id, order_id, payload_raw, error_code, error_stack, retry_count, created_at
       )
       SELECT merchant_id, external_order_id,
              jsonb_build_object('compensation_id', id, 'step', $2::text, 'request', request_payload),
              $3, 'internal detail', 5, $4
       FROM compensations WHERE id = $1
       RETURNING id`,
      [
        orderId,
        failure.step ?? 'PURCHASE',
        failure.errorCode ?? 'CLIMATETRADE_HTTP_503',
        failure.createdAt ?? new Date().toISOString(),
      ],
    );
  }

  /** A notice the worker could not read: it belongs to no order. */
  public async createUnreadableNotice(): Promise<string> {
    return this.insert(
      `INSERT INTO dlq_events (payload_raw, error_code, error_stack)
       VALUES ('{"message_id": "m-1", "raw_body": "{roto"}', 'INVALID_EVENT', 'Unexpected token')
       RETURNING id`,
      [],
    );
  }

  public async addDebt(merchantId: string, amountCop: number): Promise<void> {
    await this.addMovement(merchantId, { type: 'DEBIT_OFFSET', amountCop });
  }

  public async addMovement(merchantId: string, movement: NewMovement): Promise<string> {
    return this.insert(
      `INSERT INTO merchant_ledger (
         merchant_id, entry_type, amount_cop, reference_id, metadata, created_at
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING id`,
      [
        merchantId,
        movement.type,
        movement.amountCop,
        movement.reference ?? randomUUID(),
        movement.metadata === undefined ? null : JSON.stringify(movement.metadata),
        movement.createdAt ?? new Date().toISOString(),
      ],
    );
  }

  /** The ledger refuses to delete, but a test database can be emptied whole. */
  public async clearLedger(): Promise<void> {
    await this.pool.query('TRUNCATE merchant_ledger, admin_audit_log');
    await this.pool.query('UPDATE merchants SET current_balance_cop = 0');
  }

  public async count(table: string, where = 'true', values: unknown[] = []): Promise<number> {
    const result = await this.pool.query<{ count: string }>(
      `SELECT count(*) FROM ${table} WHERE ${where}`,
      values,
    );
    return Number(result.rows[0]?.count);
  }

  private async insert(sql: string, values: unknown[]): Promise<string> {
    const id = (await this.pool.query<{ id: string }>(sql, values)).rows[0]?.id;
    if (id === undefined) {
      throw new Error('The row was not inserted');
    }
    return id;
  }
}
