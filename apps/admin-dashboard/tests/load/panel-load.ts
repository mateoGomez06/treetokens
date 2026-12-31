/**
 * Measures SC-005: every screen in less than 2 seconds with 100,000 orders, also with 20
 * people at once. It needs `npm run build` first and uses its own database.
 */
import { setTimeout as sleep } from 'node:timers/promises';

import { createAccessToken } from '../../src/server/application/access-token';
import { PgOrderReader } from '../../src/server/infrastructure/postgres/pg-order.reader';
import { startPanelServer } from '../support/panel-server';
import { TestDatabase } from '../support/test-database';

const ORDERS = 100_000;
const PEOPLE = 20;
const LIMIT_MS = 2000;
const PORT = 3103;
const PANEL_URL = `http://localhost:${PORT}`;

/** The whole load falls in the current month: the worst case for its totals. */
const INSERT_ORDERS = `
  INSERT INTO compensations (
    merchant_id, external_order_id, project_id, bonos_quantity, amount_customer_cop,
    cost_merchant_cop, kg_co2_offset, status, email_status, customer_email,
    customer_first_name, customer_last_name, payload_hash, request_payload, climatetrade_tx_id,
    created_at
  )
  SELECT m.ids[1 + n % array_length(m.ids, 1)], 'ORD-' || n, p.id, 1 + n % 5, 1000, 500, 10,
         CASE WHEN n % 1000 = 0 THEN 'FAILED' WHEN n % 97 = 0 THEN 'PENDING' ELSE 'COMPLETED' END
           ::compensation_status,
         'SENT', 'comprador' || n || '@example.com', 'María', 'Gómez', 'hash', '{}', 'CT-' || n,
         clock_timestamp() - n * (clock_timestamp() - date_trunc('month', clock_timestamp())) / $1::int
  FROM generate_series(1, $1::int) n,
       (SELECT array_agg(id) AS ids FROM merchants) m,
       (SELECT id FROM projects WHERE is_active LIMIT 1) p`;

/** Every failed order waits for a person, and there are many others already resolved. */
const INSERT_FAILURES = `
  INSERT INTO dlq_events (merchant_id, order_id, payload_raw, error_code, retry_count, is_resolved)
  SELECT merchant_id, external_order_id,
         jsonb_build_object('compensation_id', id, 'step', 'PURCHASE', 'request', request_payload),
         'CLIMATETRADE_HTTP_503', 5, status <> 'FAILED'
  FROM compensations
  WHERE status = 'FAILED' OR climatetrade_tx_id LIKE 'CT-1%'`;

/** One charge per purchased order. The trigger would take minutes to add them one by one. */
const INSERT_CHARGES = `
  ALTER TABLE merchant_ledger DISABLE TRIGGER trg_apply_ledger_entry;
  INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id, metadata, created_at)
  SELECT merchant_id, 'DEBIT_OFFSET', cost_merchant_cop, id,
         jsonb_build_object('external_order_id', external_order_id), created_at
  FROM compensations
  WHERE status = 'COMPLETED';
  UPDATE merchants m
  SET current_balance_cop = (SELECT sum(amount_cop) FROM merchant_ledger WHERE merchant_id = m.id);
  ALTER TABLE merchant_ledger ENABLE TRIGGER trg_apply_ledger_entry`;

async function openSession(database: TestDatabase): Promise<string> {
  const userId = await database.createUser({ email: 'carga@example.com', password: 'x' });
  const { token, tokenHash } = createAccessToken();
  await database.pool.query(
    `INSERT INTO user_sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + interval '1 hour')`,
    [tokenHash, userId],
  );
  return `treetokens_session=${token}`;
}

async function waitUntilReady(): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const response = await fetch(`${PANEL_URL}/api/health`).catch(() => null);
    if (response?.ok === true) {
      return;
    }
    await sleep(500);
  }
  throw new Error('The panel did not start. Run `npm run build` first.');
}

async function main(): Promise<void> {
  const database = await TestDatabase.create('load');
  for (let index = 1; index <= 30; index += 1) {
    await database.createMerchant(`comercio-${index}`, `Comercio ${index}`);
  }
  await database.pool.query(INSERT_ORDERS, [ORDERS]);
  await database.pool.query(INSERT_FAILURES);
  await database.pool.query(INSERT_CHARGES);
  await database.pool.query('VACUUM ANALYZE compensations, dlq_events, merchant_ledger, merchants');

  const cookie = await openSession(database);
  const orders = new PgOrderReader(database.pool);
  const panel = startPanelServer({ databaseUrl: database.url, port: PORT, stdio: 'ignore' });

  async function openScreen(path: string, expected: string): Promise<void> {
    const response = await fetch(`${PANEL_URL}${path}`, { headers: { cookie } });
    const html = await response.text();
    if (!response.ok || !html.includes(expected)) {
      throw new Error(`${path} did not show '${expected}' (${response.status})`);
    }
  }

  const oldRow = await database.pool.query<{ cursor: string }>(
    `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '_' || id AS cursor
     FROM compensations WHERE external_order_id = $1`,
    [`ORD-${ORDERS - 100}`],
  );

  const measures: readonly (readonly [string, () => Promise<unknown>])[] = [
    ['Resumen', () => openScreen('/', 'Resumen de')],
    ['Lista de órdenes', () => openScreen('/compensaciones', 'ORD-1')],
    ['Solo con error', () => openScreen('/compensaciones?estado=error', 'ORD-1000')],
    ['Un comercio', () => openScreen('/compensaciones?comercio=comercio-7', 'ORD-')],
    [
      'Última página',
      () => openScreen(`/compensaciones?desde=${oldRow.rows[0]?.cursor ?? ''}`, 'Volver a las más'),
    ],
    ['Contingencia', () => openScreen('/contingencia', 'ORD-1000')],
    ['Contingencia, resueltas', () => openScreen('/contingencia?estado=resueltos', 'Volvió al')],
    ['Facturación', () => openScreen('/facturacion', 'Ver más antiguas')],
    ['Facturación, un comercio', () => openScreen('/facturacion?comercio=comercio-7', 'ORD-')],
    ['Comercios', () => openScreen('/comercios', 'Comercio 30')],
    ['Descargar movimientos', () => openScreen('/api/facturacion/export', 'ORD-1;')],
    ['Buscar por número', () => orders.search('ORD-9999', 50)],
    ['Buscar por correo', () => orders.search('comprador50000@example.com', 50)],
    [
      `${PEOPLE} personas a la vez`,
      () => Promise.all(Array.from({ length: PEOPLE }, () => openScreen('/', 'Resumen de'))),
    ],
  ];

  let slowest = 0;
  try {
    await waitUntilReady();
    for (const [name, run] of measures) {
      const startedAt = performance.now();
      await run();
      const elapsed = Math.round(performance.now() - startedAt);
      slowest = Math.max(slowest, elapsed);
      console.info(`${name.padEnd(24)} ${String(elapsed).padStart(5)} ms`);
    }
  } finally {
    panel.kill();
    await database.close();
  }
  console.info(`\nMáximo ${slowest} ms con ${ORDERS} órdenes. Límite: ${LIMIT_MS} ms.`);
  process.exitCode = slowest < LIMIT_MS ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
