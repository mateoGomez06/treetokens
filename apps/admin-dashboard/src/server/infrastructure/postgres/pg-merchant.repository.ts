import type { Pool, PoolClient } from 'pg';

import type {
  KeyRenewal,
  MerchantData,
  MerchantDetail,
  MerchantKey,
  MerchantRepository,
  MerchantSummary,
  MerchantUpdate,
  NewMerchant,
  StatusChange,
  StoredCredential,
} from '../../application/ports/merchant.repository';
import { KEY_GRACE_HOURS, type MerchantStatus } from '../../domain/merchant';
import { recordChange } from './change-log';
import { runInTransaction } from './database';
import { onlyRow } from './rows';

const SUMMARY_COLUMNS = `
  id, code, name, contact_email, cost_per_offset_cop AS rate, status,
  current_balance_cop AS balance`;

/** Same condition the Ingestion API uses to accept a key. */
const USABLE_KEY_SQL = 'is_active AND (expires_at IS NULL OR expires_at > clock_timestamp())';

/** PostgreSQL sends BIGINT as text. */
interface SummaryRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly contact_email: string;
  readonly rate: string;
  readonly status: MerchantStatus;
  readonly balance: string;
}

interface KeyRow {
  readonly id: string;
  readonly api_key: string;
  readonly is_test: boolean;
  readonly created_at: Date;
  readonly expires_at: Date | null;
}

function toSummary(row: SummaryRow): MerchantSummary {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    contactEmail: row.contact_email,
    rateCop: Number(row.rate),
    status: row.status,
    balanceCop: Number(row.balance),
  };
}

function toKey(row: KeyRow): MerchantKey {
  return {
    id: row.id,
    apiKey: row.api_key,
    isTest: row.is_test,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

/** Only what changed, with the value before and after. */
function compareData(seen: MerchantData, data: MerchantData): Record<string, unknown> {
  const columns = { name: 'name', contactEmail: 'contact_email', rateCop: 'cost_per_offset_cop' };
  return Object.fromEntries(
    (Object.keys(columns) as (keyof typeof columns)[])
      .filter((key) => seen[key] !== data[key])
      .map((key) => [columns[key], { from: seen[key], to: data[key] }]),
  );
}

async function insertKey(
  client: PoolClient,
  merchantId: string,
  { apiKey, encryptedSecret, isTest }: StoredCredential,
): Promise<string> {
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO merchant_api_keys (merchant_id, api_key, secret_key_encrypted, is_test)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [merchantId, apiKey, encryptedSecret, isTest],
  );
  return onlyRow(inserted.rows).id;
}

export class PgMerchantRepository implements MerchantRepository {
  public constructor(private readonly pool: Pool) {}

  public async list(): Promise<readonly MerchantSummary[]> {
    const result = await this.pool.query<SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM merchants ORDER BY name, code`,
    );
    return result.rows.map(toSummary);
  }

  public async findById(id: string): Promise<MerchantDetail | null> {
    const [merchants, keys] = await Promise.all([
      this.pool.query<SummaryRow & { readonly created_at: Date }>(
        `SELECT ${SUMMARY_COLUMNS}, created_at FROM merchants WHERE id = $1`,
        [id],
      ),
      this.pool.query<KeyRow>(
        `SELECT id, api_key, is_test, created_at, expires_at FROM merchant_api_keys
         WHERE merchant_id = $1 AND ${USABLE_KEY_SQL}
         ORDER BY created_at DESC, id DESC`,
        [id],
      ),
    ]);
    const row = merchants.rows[0];
    return row === undefined
      ? null
      : { ...toSummary(row), createdAt: row.created_at, keys: keys.rows.map(toKey) };
  }

  public async create(merchant: NewMerchant): Promise<string | null> {
    const { code, name, contactEmail, rateCop, userId, credentials } = merchant;
    return runInTransaction(this.pool, async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO merchants (code, name, contact_email, cost_per_offset_cop)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO NOTHING
         RETURNING id`,
        [code, name, contactEmail, rateCop],
      );
      const id = inserted.rows[0]?.id;
      if (id === undefined) {
        return null;
      }
      for (const credential of credentials) {
        await insertKey(client, id, credential);
      }
      await recordChange(client, {
        userId,
        action: 'merchant.created',
        entityType: 'merchant',
        entityId: id,
        changes: { code, name, contact_email: contactEmail, cost_per_offset_cop: rateCop },
      });
      return id;
    });
  }

  /**
   * Compares the values and not `updated_at`, which also changes with every charge. Orders
   * keep the rate they were created with, so a new one never touches them.
   */
  public async update({ merchantId, userId, seen, data }: MerchantUpdate): Promise<boolean> {
    return runInTransaction(this.pool, async (client) => {
      const updated = await client.query(
        `UPDATE merchants SET name = $2, contact_email = $3, cost_per_offset_cop = $4
         WHERE id = $1 AND name = $5 AND contact_email = $6 AND cost_per_offset_cop = $7`,
        [
          merchantId,
          data.name,
          data.contactEmail,
          data.rateCop,
          seen.name,
          seen.contactEmail,
          seen.rateCop,
        ],
      );
      if (updated.rowCount === 0) {
        return false;
      }
      await recordChange(client, {
        userId,
        action: 'merchant.updated',
        entityType: 'merchant',
        entityId: merchantId,
        changes: compareData(seen, data),
      });
      return true;
    });
  }

  public async changeStatus(change: StatusChange): Promise<boolean> {
    const { merchantId, userId, seen, status } = change;
    return runInTransaction(this.pool, async (client) => {
      const updated = await client.query(
        'UPDATE merchants SET status = $2 WHERE id = $1 AND status = $3',
        [merchantId, status, seen],
      );
      if (updated.rowCount === 0) {
        return false;
      }
      await recordChange(client, {
        userId,
        action: 'merchant.status',
        entityType: 'merchant',
        entityId: merchantId,
        changes: { status: { from: seen, to: status } },
      });
      return true;
    });
  }

  /**
   * Two people renewing at once would leave the first new key about to expire without anyone
   * knowing, so the second one is told. Orders keep coming in meanwhile: this lock does not
   * stop them.
   */
  public async renewKey(renewal: KeyRenewal): Promise<boolean> {
    const { merchantId, userId, seenKeyId, revokesNow, credential } = renewal;
    return runInTransaction(this.pool, async (client) => {
      await client.query('SELECT 1 FROM merchants WHERE id = $1 FOR NO KEY UPDATE', [merchantId]);
      const newest = await client.query<{ id: string }>(
        `SELECT id FROM merchant_api_keys
         WHERE merchant_id = $1 AND is_test = $2 AND ${USABLE_KEY_SQL}
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [merchantId, credential.isTest],
      );
      if ((newest.rows[0]?.id ?? null) !== seenKeyId) {
        return false;
      }

      // A key that was already about to expire keeps its own time.
      await client.query(
        `UPDATE merchant_api_keys
         SET is_active = NOT $3,
             expires_at = CASE WHEN $3 THEN expires_at
                               ELSE least(expires_at, clock_timestamp() + make_interval(hours => $4))
                          END
         WHERE merchant_id = $1 AND is_test = $2 AND ${USABLE_KEY_SQL}`,
        [merchantId, credential.isTest, revokesNow, KEY_GRACE_HOURS],
      );
      const id = await insertKey(client, merchantId, credential);
      await recordChange(client, {
        userId,
        action: 'api_key.renewed',
        entityType: 'api_key',
        entityId: id,
        changes: {
          merchant_id: merchantId,
          is_test: credential.isTest,
          previous_key_id: seenKeyId,
          previous_revoked_now: revokesNow,
        },
      });
      return true;
    });
  }
}
