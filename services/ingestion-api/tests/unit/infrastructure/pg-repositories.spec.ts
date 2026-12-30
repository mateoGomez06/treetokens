import type { Pool } from 'pg';

import { PgCompensationRepository } from '../../../src/infrastructure/postgres/pg-compensation.repository';
import { PgMerchantAuthRepository } from '../../../src/infrastructure/postgres/pg-merchant-auth.repository';
import { checkDatabaseHealth, createPostgresPool } from '../../../src/infrastructure/postgres/pool';

function makeMockPool(queryFn: jest.Mock): Pool {
  return { query: queryFn } as unknown as Pool;
}

describe('PostgreSQL Repositories & Pool (Unit with Mock Pool)', () => {
  it('createPostgresPool instantiates Pool and checkDatabaseHealth handles ok, empty rows, and errors', async () => {
    const pool = createPostgresPool({
      connectionString: 'postgresql://postgres:postgres@localhost:5432/treetokens_db',
      max: 2,
      idleTimeoutMillis: 1000,
      connectionTimeoutMillis: 1000,
    });
    await pool.end();

    const okQuery = jest.fn().mockResolvedValue({ rows: [{ ok: 1 }] });
    await expect(checkDatabaseHealth(makeMockPool(okQuery))).resolves.toBe(true);

    const emptyQuery = jest.fn().mockResolvedValue({ rows: [] });
    await expect(checkDatabaseHealth(makeMockPool(emptyQuery))).resolves.toBe(false);

    const failQuery = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(checkDatabaseHealth(makeMockPool(failQuery))).resolves.toBe(false);
  });

  it('PgMerchantAuthRepository maps string/number BIGINT and rejects invalid negative BIGINT', async () => {
    const queryFn = jest
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            api_key_id: 'k-1',
            merchant_id: 'm-1',
            secret_key_encrypted: 'vault:v1:aes256gcm:abc',
            is_test: false,
            merchant_code: 'tienda-demo',
            merchant_status: 'ACTIVE',
            cost_per_offset_cop: '500',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            api_key_id: 'k-2',
            merchant_id: 'm-2',
            secret_key_encrypted: 'vault:v1:aes256gcm:abc',
            is_test: true,
            merchant_code: 'tienda-num',
            merchant_status: 'ACTIVE',
            cost_per_offset_cop: 750,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            api_key_id: 'k-3',
            merchant_id: 'm-3',
            secret_key_encrypted: 'vault:v1:aes256gcm:abc',
            is_test: false,
            merchant_code: 'tienda-bad',
            merchant_status: 'ACTIVE',
            cost_per_offset_cop: '-10',
          },
        ],
      });

    const repo = new PgMerchantAuthRepository(makeMockPool(queryFn));
    await expect(repo.findActiveKeyWithMerchant('missing')).resolves.toBeNull();

    const authStr = await repo.findActiveKeyWithMerchant('sta_live_demo');
    expect(authStr?.costPerOffsetCop).toBe(500);

    const authNum = await repo.findActiveKeyWithMerchant('sta_test_num');
    expect(authNum?.costPerOffsetCop).toBe(750);

    await expect(repo.findActiveKeyWithMerchant('sta_bad')).rejects.toThrow(/Invalid BIGINT/);
  });

  it('PgCompensationRepository maps rows (including published_at & numeric fields), handles 23505, empty returns, and markAsPublished', async () => {
    const sampleRow = {
      id: 'comp-1',
      merchant_id: 'm-1',
      external_order_id: 'ORD-1',
      project_id: 'proj-1',
      bonos_quantity: 2,
      amount_customer_cop: '1000',
      cost_merchant_cop: 1000,
      currency: 'COP',
      fx_rate: '4125.500000',
      kg_co2_offset: 12.3456,
      status: 'PENDING',
      email_status: 'PENDING',
      customer_email: 'a@b.co',
      customer_first_name: 'Juan',
      customer_last_name: 'Pérez',
      certificate_language: 'es',
      payload_hash: 'a'.repeat(64),
      request_payload: {
        external_order_id: 'ORD-1',
        amount_customer_cop: 1000,
        bonos_quantity: 2,
        certificate_language: 'es' as const,
        customer: { first_name: 'Juan', last_name: 'Pérez', email: 'a@b.co' },
      },
      is_test: false,
      certificate_url: null,
      published_at: '2026-12-01T15:00:05.000Z',
      created_at: '2026-12-01T15:00:00.000Z',
      updated_at: new Date('2026-12-01T15:00:00Z'),
    };

    const invalidNumericRow = {
      ...sampleRow,
      fx_rate: 'NaN',
      kg_co2_offset: null,
      published_at: null,
    };

    const invalidBigIntRow = {
      ...sampleRow,
      amount_customer_cop: '-5',
    };

    const queryFn = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: 'proj-1' }] })
      .mockResolvedValueOnce({ rows: [] }) // no active project
      .mockResolvedValueOnce({ rows: [] }) // findByIdempotencyKey not found
      .mockResolvedValueOnce({ rows: [sampleRow] }) // findByIdempotencyKey found
      .mockResolvedValueOnce({ rows: [invalidNumericRow] }) // findByIdempotencyKey null published_at & NaN fx_rate
      .mockResolvedValueOnce({ rows: [invalidBigIntRow] }) // invalid BIGINT
      .mockResolvedValueOnce({ rows: [sampleRow] }) // insertPending CREATED
      .mockResolvedValueOnce({ rows: [] }) // insertPending returned no rows
      .mockRejectedValueOnce(Object.assign(new Error('duplicate key'), { code: '23505' }))
      .mockRejectedValueOnce('non-object-error')
      .mockResolvedValueOnce({ rows: [{ published_at: '2026-12-01T15:01:00.000Z' }] }) // markAsPublished hit
      .mockResolvedValueOnce({ rows: [] }); // markAsPublished miss

    const repo = new PgCompensationRepository(makeMockPool(queryFn));

    await expect(repo.findDefaultActiveProjectId()).resolves.toBe('proj-1');
    expect(queryFn).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/is_active = true\s+ORDER BY climatetrade_project_id ASC, vintage_year ASC/),
    );
    await expect(repo.findDefaultActiveProjectId()).resolves.toBeNull();
    await expect(
      repo.findByIdempotencyKey({ merchantId: 'm-1', isTest: false, externalOrderId: 'NONE' }),
    ).resolves.toBeNull();

    const found = await repo.findByIdempotencyKey({
      merchantId: 'm-1',
      isTest: false,
      externalOrderId: 'ORD-1',
    });
    expect(found?.costMerchantCop).toBe(1000);
    expect(found?.fxRate).toBe(4125.5);
    expect(found?.kgCo2Offset).toBe(12.3456);
    expect(found?.publishedAt).toEqual(new Date('2026-12-01T15:00:05.000Z'));

    const foundUnpublished = await repo.findByIdempotencyKey({
      merchantId: 'm-1',
      isTest: false,
      externalOrderId: 'ORD-2',
    });
    expect(foundUnpublished?.fxRate).toBeNull();
    expect(foundUnpublished?.publishedAt).toBeNull();

    await expect(
      repo.findByIdempotencyKey({ merchantId: 'm-1', isTest: false, externalOrderId: 'ORD-BAD' }),
    ).rejects.toThrow(/Invalid BIGINT/);

    const insertInput = {
      merchantId: 'm-1',
      externalOrderId: 'ORD-1',
      projectId: 'proj-1',
      bonosQuantity: 2,
      amountCustomerCop: 1000,
      costMerchantCop: 1000,
      customerEmail: 'a@b.co',
      customerFirstName: 'Juan',
      customerLastName: 'Pérez',
      certificateLanguage: 'es' as const,
      payloadHash: 'a'.repeat(64),
      requestPayload: sampleRow.request_payload,
      isTest: false,
    };

    const created = await repo.insertPending(insertInput);
    expect(created.status).toBe('CREATED');

    await expect(repo.insertPending(insertInput)).rejects.toThrow(/returned no rows/);

    const conflict = await repo.insertPending(insertInput);
    expect(conflict).toEqual({ status: 'UNIQUE_VIOLATION' });

    await expect(repo.insertPending(insertInput)).rejects.toBe('non-object-error');

    const marked = await repo.markAsPublished('comp-1');
    expect(marked).toEqual(new Date('2026-12-01T15:01:00.000Z'));

    const markedMissing = await repo.markAsPublished('comp-missing');
    expect(markedMissing).toBeNull();
  });
});
