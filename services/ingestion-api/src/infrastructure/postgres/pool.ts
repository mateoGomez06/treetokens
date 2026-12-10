import { Pool } from 'pg';

export interface DatabasePoolConfig {
  readonly connectionString: string;
  readonly max: number;
  readonly idleTimeoutMillis: number;
  readonly connectionTimeoutMillis: number;
}

export function createPostgresPool(config: DatabasePoolConfig): Pool {
  return new Pool({
    connectionString: config.connectionString,
    max: config.max,
    idleTimeoutMillis: config.idleTimeoutMillis,
    connectionTimeoutMillis: config.connectionTimeoutMillis,
  });
}

export async function checkDatabaseHealth(pool: Pool): Promise<boolean> {
  try {
    const result = await pool.query<{ ok: number }>('SELECT 1 AS ok');
    const firstRow = result.rows[0];
    return firstRow !== undefined && firstRow.ok === 1;
  } catch {
    return false;
  }
}
