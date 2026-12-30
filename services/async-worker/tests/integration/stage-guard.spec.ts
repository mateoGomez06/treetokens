import { Pool } from 'pg';

import { assertPreproductionDatabase } from '../../src/infrastructure/postgres/stage-guard';
import { TestDatabase } from './helpers/test-database';

describe('assertPreproductionDatabase', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await TestDatabase.create('stage');
  });
  afterAll(async () => {
    await database.close();
  });

  /** The setting only applies to new connections. */
  const check = async (setting: string): Promise<void> => {
    const { pathname } = new URL(database.url);
    await database.pool.query(`ALTER DATABASE ${pathname.slice(1)} ${setting}`);
    const pool = new Pool({ connectionString: database.url, max: 1 });
    try {
      await assertPreproductionDatabase(pool);
    } finally {
      await pool.end();
    }
  };

  it('accepts a database marked as preproduction', async () => {
    await expect(check("SET app.stage = 'preproduction'")).resolves.toBeUndefined();
  });

  it('refuses a database with another mark', async () => {
    await expect(check("SET app.stage = 'production'")).rejects.toThrow(/dice 'production'/);
  });

  it('refuses a database without mark', async () => {
    await expect(check('RESET app.stage')).rejects.toThrow(/no tiene esa marca/);
  });
});
