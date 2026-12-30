import type { Pool } from 'pg';

const REQUIRED_STAGE = 'preproduction';

/**
 * Ledger entries can never be deleted, so test debits must not reach the real accounts.
 * The mark lives in the database itself: a wrong DATABASE_URL is caught here.
 */
export async function assertPreproductionDatabase(pool: Pool): Promise<void> {
  const result = await pool.query<{ stage: string | null }>(
    "SELECT current_setting('app.stage', true) AS stage",
  );
  const stage = result.rows[0]?.stage ?? null;
  if (stage !== REQUIRED_STAGE) {
    const found = stage === null || stage.length === 0 ? 'no tiene esa marca' : `dice '${stage}'`;
    throw new Error(
      `La base de datos no está marcada como preproducción (app.stage ${found}). ` +
        'El worker no arranca para no anotar cobros de prueba en cuentas reales.',
    );
  }
}
