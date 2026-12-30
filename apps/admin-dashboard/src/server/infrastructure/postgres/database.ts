import { Pool, type PoolClient } from 'pg';

const REQUIRED_STAGE = 'preproduction';

export function createDatabasePool(connectionString: string, max: number): Pool {
  const pool = new Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 15_000,
  });
  // Without a listener, a connection dropped while idle would stop the whole panel.
  pool.on('error', (error) => {
    console.error('Se perdió una conexión con la base de datos:', error.message);
  });
  return pool;
}

/** The mark lives in the database itself: a wrong DATABASE_URL is caught here. */
export async function assertPreproductionDatabase(pool: Pool): Promise<void> {
  const result = await pool.query<{ stage: string | null }>(
    "SELECT current_setting('app.stage', true) AS stage",
  );
  if (result.rows[0]?.stage !== REQUIRED_STAGE) {
    throw new Error(
      'La base de datos no está marcada como preproducción (app.stage). ' +
        'El panel no arranca para no mostrar ni cambiar datos reales.',
    );
  }
}

export async function runInTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let connectionError: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error: unknown) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError: unknown) {
      // A connection that cannot roll back must not return to the pool.
      connectionError =
        rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
    }
    throw error;
  } finally {
    client.release(connectionError);
  }
}
