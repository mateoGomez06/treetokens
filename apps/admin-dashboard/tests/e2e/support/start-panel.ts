/** Starts the panel for the browser tests, against a new database with known accounts. */
import { mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';

import { startPanelServer } from '../../support/panel-server';
import { TestDatabase } from '../../support/test-database';
import { startWorkerServer } from '../../support/worker-server';
import {
  ADMIN,
  DATABASE_SUITE,
  FORGETFUL_OPERATOR,
  LEAVING_OPERATOR,
  MERCHANT,
  OPERATOR,
  PANEL_LOG,
  PANEL_PORT,
  PASSWORD,
  WORKER_PORT,
  WORKER_URL,
} from './panel';

async function prepareDatabase(): Promise<string> {
  const database = await TestDatabase.create(DATABASE_SUITE);
  await database.createUser({ email: ADMIN, password: PASSWORD, role: 'SUPERADMIN' });
  for (const email of [OPERATOR, LEAVING_OPERATOR, FORGETFUL_OPERATOR]) {
    await database.createUser({ email, password: PASSWORD });
  }
  await database.createUser({ email: MERCHANT, password: PASSWORD, role: 'MERCHANT_ADMIN' });
  await database.createMerchant('otra-tienda', 'Otra tienda');
  await database.close();
  return database.url;
}

async function main(): Promise<void> {
  const databaseUrl = await prepareDatabase();
  mkdirSync(dirname(PANEL_LOG), { recursive: true });
  const log = openSync(PANEL_LOG, 'w');
  const stdio = ['ignore', log, log] as const;
  const worker = await startWorkerServer({ databaseUrl, port: WORKER_PORT, stdio: [...stdio] });
  const panel = startPanelServer({
    databaseUrl,
    port: PANEL_PORT,
    workerUrl: WORKER_URL,
    stdio: [...stdio],
  });
  for (const server of [worker, panel]) {
    server.on('exit', (code) => process.exit(code ?? 1));
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      worker.kill();
      panel.kill();
    });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
