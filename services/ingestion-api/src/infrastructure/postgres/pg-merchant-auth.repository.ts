import type { Pool } from 'pg';

import type { MerchantAuthRepository } from '../../application/ports/merchant-auth.repository';
import type { MerchantAuthContext, MerchantStatus } from '../../domain/entities/merchant-auth';

interface MerchantAuthRow {
  readonly api_key_id: string;
  readonly merchant_id: string;
  readonly secret_key_encrypted: string;
  readonly is_test: boolean;
  readonly merchant_code: string;
  readonly merchant_status: MerchantStatus;
  readonly cost_per_offset_cop: string | number;
}

function parseSafeBigInt(value: string | number, columnName: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid BIGINT value for ${columnName}: ${String(value)}`);
  }
  return parsed;
}

export class PgMerchantAuthRepository implements MerchantAuthRepository {
  private readonly pool: Pool;

  public constructor(pool: Pool) {
    this.pool = pool;
  }

  public async findActiveKeyWithMerchant(apiKey: string): Promise<MerchantAuthContext | null> {
    const query = `
      SELECT
        k.id AS api_key_id,
        k.merchant_id,
        k.secret_key_encrypted,
        k.is_test,
        m.code AS merchant_code,
        m.status AS merchant_status,
        m.cost_per_offset_cop
      FROM merchant_api_keys k
      INNER JOIN merchants m ON m.id = k.merchant_id
      WHERE k.api_key = $1
        AND k.is_active = true
        AND (k.expires_at IS NULL OR k.expires_at > clock_timestamp())
      LIMIT 1
    `;

    const result = await this.pool.query<MerchantAuthRow>(query, [apiKey]);
    const row = result.rows[0];
    if (row === undefined) {
      return null;
    }

    return {
      apiKeyId: row.api_key_id,
      merchantId: row.merchant_id,
      merchantCode: row.merchant_code,
      merchantStatus: row.merchant_status,
      costPerOffsetCop: parseSafeBigInt(row.cost_per_offset_cop, 'cost_per_offset_cop'),
      isTest: row.is_test,
      secretKeyEncrypted: row.secret_key_encrypted,
    };
  }
}
