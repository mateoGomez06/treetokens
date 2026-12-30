import { Client } from 'pg';

import {
  assertPreproductionDatabase,
  createDatabasePool,
  runInTransaction,
} from '@/server/infrastructure/postgres/database';

import { TestDatabase } from '../support/test-database';

describe('Database connection', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await TestDatabase.create('connection');
  });

  afterAll(async () => database.close());

  it('accepts a database marked as preproduction', async () => {
    const pool = createDatabasePool(database.url, 1);
    await expect(assertPreproductionDatabase(pool)).resolves.toBeUndefined();
    await pool.end();
  });

  it.each(['production', ''])("refuses a database marked as '%s'", async (stage) => {
    const pool = createDatabasePool(
      `${database.url}?options=${encodeURIComponent(`-c app.stage=${stage}`)}`,
      1,
    );
    await expect(assertPreproductionDatabase(pool)).rejects.toThrow('preproducción');
    await pool.end();
  });

  it('undoes everything when one step fails', async () => {
    const merchants = await database.count('merchants');

    await expect(
      runInTransaction(database.pool, async (client) => {
        await client.query(
          "INSERT INTO merchants (code, name, contact_email) VALUES ('x', 'X', 'x@example.com')",
        );
        throw new Error('second step failed');
      }),
    ).rejects.toThrow('second step failed');

    expect(await database.count('merchants')).toBe(merchants);
  });

  it('survives a connection closed by the server while idle', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const pool = createDatabasePool(database.url, 1);
    const pid = (await pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid;

    const admin = new Client({ connectionString: database.url });
    await admin.connect();
    const lost = new Promise((resolve) => pool.once('error', resolve));
    await admin.query('SELECT pg_terminate_backend($1)', [pid]);
    await admin.end();
    await lost;

    expect((await pool.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);
    expect(logged).toHaveBeenCalled();
    await pool.end();
  });
});
