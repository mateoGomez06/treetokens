import type { ChildProcess } from 'node:child_process';

import type { ApiCredential } from '@/server/application/api-credential';
import type { MerchantDetail } from '@/server/application/ports/merchant.repository';
import { CreateMerchantUseCase } from '@/server/application/use-cases/create-merchant.use-case';
import { RenewApiKeyUseCase } from '@/server/application/use-cases/renew-api-key.use-case';
import { PgMerchantRepository } from '@/server/infrastructure/postgres/pg-merchant.repository';
import { LocalSecretEncryptor } from '@/server/infrastructure/security/secret-encryptors';

import { sendOrder, startApiServer, TEST_ENCRYPTION_KEY } from '../support/api-server';
import { TestDatabase } from '../support/test-database';

const API_PORT = 3106;
const HOUR_MS = 3_600_000;
const NOBODY = '01900000-0000-7000-8000-000000000000';

describe('Merchants and their keys', () => {
  let database: TestDatabase;
  let api: ChildProcess;
  let merchants: PgMerchantRepository;
  let createMerchant: CreateMerchantUseCase;
  let renewApiKey: RenewApiKeyUseCase;
  let userId: string;
  let lastCode = 0;

  interface Shop {
    readonly id: string;
    readonly code: string;
    readonly live: ApiCredential;
    readonly test: ApiCredential;
  }

  async function createShop(rateCop = 500): Promise<Shop> {
    lastCode += 1;
    const code = `tienda-${lastCode}`;
    const result = await createMerchant.execute({
      code,
      name: `Tienda ${lastCode}`,
      contactEmail: 'ana@example.com',
      rateCop,
      userId,
    });
    if (result.kind !== 'CREATED') {
      throw new Error('The shop was not created');
    }
    const [live, test] = result.credentials;
    if (live === undefined || test === undefined) {
      throw new Error('The shop has no keys');
    }
    return { id: result.merchantId, code, live, test };
  }

  async function read(id: string): Promise<MerchantDetail> {
    const merchant = await merchants.findById(id);
    if (merchant === null) {
      throw new Error('The shop does not exist');
    }
    return merchant;
  }

  async function renew(
    shop: Shop,
    { isTest = false, revokesNow = false, seenKeyId }: {
      readonly isTest?: boolean;
      readonly revokesNow?: boolean;
      readonly seenKeyId?: string;
    } = {},
  ): Promise<ApiCredential | null> {
    const current = (await read(shop.id)).keys.find((key) => key.isTest === isTest);
    return renewApiKey.execute({
      merchantId: shop.id,
      userId,
      seenKeyId: seenKeyId ?? current?.id ?? null,
      revokesNow,
      isTest,
    });
  }

  async function readChanges(entityId: string): Promise<unknown[]> {
    const result = await database.pool.query(
      `SELECT action, entity_type, changes, user_id FROM admin_audit_log
       WHERE entity_id = $1 ORDER BY created_at, id`,
      [entityId],
    );
    return result.rows;
  }

  beforeAll(async () => {
    database = await TestDatabase.create('merchants');
    merchants = new PgMerchantRepository(database.pool);
    const encryptor = new LocalSecretEncryptor(TEST_ENCRYPTION_KEY);
    createMerchant = new CreateMerchantUseCase(merchants, encryptor);
    renewApiKey = new RenewApiKeyUseCase(merchants, encryptor);
    userId = await database.createUser({
      email: 'administradora@example.com',
      password: 'x',
      role: 'SUPERADMIN',
    });
    api = await startApiServer({ databaseUrl: database.url, port: API_PORT, stdio: 'ignore' });
  });

  afterAll(async () => {
    api?.kill();
    await database.close();
  });

  describe('new merchant', () => {
    it('sends its first order with either key, without anything else', async () => {
      const shop = await createShop();

      expect(await sendOrder(API_PORT, shop.live, 'REAL-1')).toBe(202);
      expect(await sendOrder(API_PORT, shop.test, 'PRUEBA-1')).toBe(202);

      const orders = await database.pool.query(
        `SELECT external_order_id, is_test, cost_merchant_cop::int AS cost FROM compensations
         WHERE merchant_id = $1 ORDER BY external_order_id`,
        [shop.id],
      );
      expect(orders.rows).toEqual([
        { external_order_id: 'PRUEBA-1', is_test: true, cost: 1000 },
        { external_order_id: 'REAL-1', is_test: false, cost: 1000 },
      ]);
    });

    it('does not accept the secret of another key', async () => {
      const shop = await createShop();

      expect(
        await sendOrder(API_PORT, { apiKey: shop.live.apiKey, secret: shop.test.secret }, 'X'),
      ).toBe(401);
    });

    it('keeps no secret that can be read, neither in the table nor in the log', async () => {
      const shop = await createShop();

      const stored = await database.pool.query<{ text: string }>(
        `SELECT k::text AS text FROM merchant_api_keys k WHERE merchant_id = $1
         UNION ALL SELECT a::text FROM admin_audit_log a`,
        [shop.id],
      );
      const everything = stored.rows.map(({ text }) => text).join('\n');
      expect(everything).toContain(shop.live.apiKey);
      expect(everything).not.toContain(shop.live.secret);
      expect(everything).not.toContain(shop.test.secret);
      expect(everything).not.toMatch(/sk_(live|test)_/);
    });

    it('starts active, with no debt and with a record of who created it', async () => {
      const shop = await createShop(700);

      expect(await read(shop.id)).toMatchObject({
        code: shop.code,
        status: 'ACTIVE',
        balanceCop: 0,
        rateCop: 700,
      });
      expect(await readChanges(shop.id)).toEqual([
        {
          action: 'merchant.created',
          entity_type: 'merchant',
          user_id: userId,
          changes: {
            code: shop.code,
            name: `Tienda ${lastCode}`,
            contact_email: 'ana@example.com',
            cost_per_offset_cop: 700,
          },
        },
      ]);
    });

    it('is created once when the same code arrives many times at once', async () => {
      const request = {
        code: 'repetida',
        name: 'Repetida',
        contactEmail: 'ana@example.com',
        rateCop: 500,
        userId,
      };

      const results = await Promise.all(
        Array.from({ length: 10 }, () => createMerchant.execute(request)),
      );

      expect(results.filter(({ kind }) => kind === 'CREATED')).toHaveLength(1);
      expect(await database.count('merchants', "code = 'repetida'")).toBe(1);
      expect(await database.count('merchant_api_keys', "api_key LIKE 'sta_%_repetida_%'")).toBe(2);
    });
  });

  describe('changes', () => {
    it('charges the new rate only to the orders that arrive later', async () => {
      const shop = await createShop(500);
      await sendOrder(API_PORT, shop.live, 'ANTES');
      const { name, contactEmail } = await read(shop.id);
      const seen = { name, contactEmail, rateCop: 500 };

      expect(
        await merchants.update({
          merchantId: shop.id,
          userId,
          seen,
          data: { ...seen, rateCop: 800 },
        }),
      ).toBe(true);
      await sendOrder(API_PORT, shop.live, 'DESPUES');

      const orders = await database.pool.query(
        `SELECT external_order_id AS order, cost_merchant_cop::int AS cost FROM compensations
         WHERE merchant_id = $1 ORDER BY created_at`,
        [shop.id],
      );
      expect(orders.rows).toEqual([
        { order: 'ANTES', cost: 1000 },
        { order: 'DESPUES', cost: 1600 },
      ]);
      expect((await readChanges(shop.id)).at(-1)).toMatchObject({
        action: 'merchant.updated',
        changes: { cost_per_offset_cop: { from: 500, to: 800 } },
      });
    });

    it('never overwrites what another person changed meanwhile', async () => {
      const shop = await createShop();
      const { name, contactEmail, rateCop } = await read(shop.id);
      const seen = { name, contactEmail, rateCop };
      const save = async (data: Partial<typeof seen>): Promise<boolean> =>
        merchants.update({ merchantId: shop.id, userId, seen, data: { ...seen, ...data } });

      const results = await Promise.all([save({ name: 'Uno' }), save({ name: 'Dos' })]);

      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await read(shop.id)).name).toBe(results[0] ? 'Uno' : 'Dos');
      expect(await readChanges(shop.id)).toHaveLength(2);
    });

    it('is not blocked by a charge that arrives while the form is open', async () => {
      const shop = await createShop();
      const { name, contactEmail, rateCop } = await read(shop.id);
      const seen = { name, contactEmail, rateCop };
      await database.addDebt(shop.id, 5000);

      expect(
        await merchants.update({
          merchantId: shop.id,
          userId,
          seen,
          data: { ...seen, contactEmail: 'luis@example.com' },
        }),
      ).toBe(true);
      expect(await read(shop.id)).toMatchObject({
        contactEmail: 'luis@example.com',
        balanceCop: 5000,
      });
    });
  });

  describe('suspension', () => {
    it('rejects the new orders at once, keeps the received ones and can be undone', async () => {
      const shop = await createShop();
      await sendOrder(API_PORT, shop.live, 'RECIBIDA');
      const change = async (seen: 'ACTIVE' | 'SUSPENDED'): Promise<boolean> =>
        merchants.changeStatus({
          merchantId: shop.id,
          userId,
          seen,
          status: seen === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
        });

      expect(await change('ACTIVE')).toBe(true);
      expect(await sendOrder(API_PORT, shop.live, 'NUEVA')).toBe(403);
      expect(await database.count('compensations', 'merchant_id = $1', [shop.id])).toBe(1);

      expect(await change('ACTIVE')).toBe(false);
      expect((await read(shop.id)).status).toBe('SUSPENDED');

      expect(await change('SUSPENDED')).toBe(true);
      expect(await sendOrder(API_PORT, shop.live, 'NUEVA')).toBe(202);
      expect((await readChanges(shop.id)).slice(1)).toMatchObject([
        { action: 'merchant.status', changes: { status: { from: 'ACTIVE', to: 'SUSPENDED' } } },
        { action: 'merchant.status', changes: { status: { from: 'SUSPENDED', to: 'ACTIVE' } } },
      ]);
    });
  });

  describe('renewed key', () => {
    it('works at once, and the previous one keeps working for 24 hours', async () => {
      const shop = await createShop();

      const renewed = await renew(shop);

      if (renewed === null) {
        throw new Error('The key was not renewed');
      }
      expect(await sendOrder(API_PORT, renewed, 'CON-LA-NUEVA')).toBe(202);
      expect(await sendOrder(API_PORT, shop.live, 'CON-LA-ANTERIOR')).toBe(202);
      const [current, previous] = (await read(shop.id)).keys.filter(({ isTest }) => !isTest);
      expect(current).toMatchObject({ apiKey: renewed.apiKey, expiresAt: null });
      const remaining = (previous?.expiresAt?.getTime() ?? 0) - Date.now();
      expect(remaining).toBeGreaterThan(23.9 * HOUR_MS);
      expect(remaining).toBeLessThanOrEqual(24 * HOUR_MS);

      await database.pool.query(
        "UPDATE merchant_api_keys SET expires_at = now() - interval '1 second' WHERE id = $1",
        [previous?.id],
      );
      expect(await sendOrder(API_PORT, shop.live, 'TARDE')).toBe(401);
      expect((await read(shop.id)).keys.filter(({ isTest }) => !isTest)).toHaveLength(1);
    });

    it('stops the previous one now when it was leaked, and leaves the other kind alone', async () => {
      const shop = await createShop();

      const renewed = await renew(shop, { revokesNow: true });

      expect(await sendOrder(API_PORT, shop.live, 'CON-LA-FILTRADA')).toBe(401);
      expect(await sendOrder(API_PORT, shop.test, 'CON-LA-DE-PRUEBA')).toBe(202);
      const keyId = (await read(shop.id)).keys.find(({ apiKey }) => apiKey === renewed?.apiKey)?.id;
      expect(await readChanges(keyId ?? '')).toMatchObject([
        {
          action: 'api_key.renewed',
          user_id: userId,
          changes: { merchant_id: shop.id, is_test: false, previous_revoked_now: true },
        },
      ]);
    });

    it('does not give more time to a key that was already about to expire', async () => {
      const shop = await createShop();
      await renew(shop);
      await database.pool.query(
        `UPDATE merchant_api_keys SET expires_at = now() + interval '1 hour'
         WHERE merchant_id = $1 AND expires_at IS NOT NULL`,
        [shop.id],
      );

      await renew(shop);

      const live = (await read(shop.id)).keys.filter(({ isTest }) => !isTest);
      expect(live).toHaveLength(3);
      expect(live[2]?.expiresAt?.getTime()).toBeLessThanOrEqual(Date.now() + HOUR_MS);
    });

    it('stops every previous one when the last is leaked', async () => {
      const shop = await createShop();
      const second = await renew(shop);

      const third = await renew(shop, { revokesNow: true });

      expect((await read(shop.id)).keys.filter(({ isTest }) => !isTest)).toMatchObject([
        { apiKey: third?.apiKey },
      ]);
      expect(await sendOrder(API_PORT, second ?? shop.live, 'X')).toBe(401);
    });

    it('is created once when two people renew at the same time', async () => {
      const shop = await createShop();
      const seenKeyId = (await read(shop.id)).keys.find(({ isTest }) => !isTest)?.id;

      const results = await Promise.all(
        Array.from({ length: 5 }, () => renew(shop, { seenKeyId })),
      );

      expect(results.filter((result) => result !== null)).toHaveLength(1);
      expect((await read(shop.id)).keys.filter(({ isTest }) => !isTest)).toHaveLength(2);
    });

    it('can be the first one, when none works', async () => {
      const id = await database.createMerchant('sin-llaves', 'Sin llaves');

      const credential = await renewApiKey.execute({
        merchantId: id,
        userId,
        seenKeyId: null,
        revokesNow: false,
        isTest: false,
      });

      expect(await sendOrder(API_PORT, credential ?? { apiKey: '', secret: '' }, 'X')).toBe(202);
    });

    it('is not created for a merchant that does not exist', async () => {
      expect(await merchants.findById(NOBODY)).toBeNull();
      expect(
        await renewApiKey.execute({
          merchantId: NOBODY,
          userId,
          seenKeyId: null,
          revokesNow: false,
          isTest: false,
        }),
      ).toBeNull();
    });
  });

  it('lists every merchant by name', async () => {
    await database.createMerchant('zz-ultima', 'zz Última', 'INACTIVE');

    const list = await merchants.list();

    expect(list).toHaveLength(await database.count('merchants'));
    expect(list.at(-1)).toMatchObject({ code: 'zz-ultima', status: 'INACTIVE' });
  });
});
