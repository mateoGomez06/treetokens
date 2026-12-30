import { expect, test } from '@playwright/test';

import { startPanelServer } from '../support/panel-server';
import { TestDatabase } from '../support/test-database';
import { DATABASE_SUITE } from './support/panel';

const PORT = 3102;

async function start(
  databaseUrl: string,
  stage?: string,
): Promise<{ readonly code: number | null; readonly output: string }> {
  const panel = startPanelServer({ databaseUrl, port: PORT, stage, stdio: 'pipe' });
  let output = '';
  panel.stdout?.on('data', (text) => (output += String(text)));
  panel.stderr?.on('data', (text) => (output += String(text)));
  const code = await new Promise<number | null>((resolve) => panel.on('close', resolve));
  return { code, output };
}

test.describe('El panel no arranca fuera de preproducción', () => {
  const database = TestDatabase.open(DATABASE_SUITE);
  test.afterAll(async () => database.close());

  test('con APP_STAGE de producción', async () => {
    const { code, output } = await start(database.url, 'production');

    expect(code).toBe(1);
    expect(output).toContain('El panel no puede arrancar');
  });

  test('con una base de datos sin la marca de preproducción', async () => {
    const unmarked = new URL(database.url);
    unmarked.pathname = '/postgres';
    const { code, output } = await start(unmarked.href);

    expect(code).toBe(1);
    expect(output).toContain('no está marcada como preproducción');
  });
});
