import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

import type {
  CompensationIdempotencyKey,
  CompensationInsertResult,
  CompensationRepository,
} from '../../src/application/ports/compensation.repository';
import type { MerchantAuthRepository } from '../../src/application/ports/merchant-auth.repository';
import { AuthenticateMerchantUseCase } from '../../src/application/use-cases/authenticate-merchant.use-case';
import { GetCompensationStatusUseCase } from '../../src/application/use-cases/get-compensation-status.use-case';
import { IngestCompensationUseCase } from '../../src/application/use-cases/ingest-compensation.use-case';
import { computeHmacSignature } from '../../src/domain/crypto/hmac-verifier';
import type {
  CompensationRecord,
  CreateCompensationInput,
} from '../../src/domain/entities/compensation';
import type { MerchantAuthContext } from '../../src/domain/entities/merchant-auth';
import { buildServer } from '../../src/infrastructure/http/server';
import { LocalEventPublisher } from '../../src/infrastructure/messaging/local-event-publisher';
import { LocalSecretDecryptor } from '../../src/infrastructure/security/local-secret-decryptor';

class InMemoryCompensationRepo implements CompensationRepository {
  private readonly records = new Map<string, CompensationRecord>();
  public activeProjectId: string | null = 'project-uuid-default';

  private keyOf(k: CompensationIdempotencyKey): string {
    return `${k.merchantId}:${String(k.isTest)}:${k.externalOrderId}`;
  }

  public async findDefaultActiveProjectId(): Promise<string | null> {
    return this.activeProjectId;
  }

  public async findByIdempotencyKey(
    key: CompensationIdempotencyKey,
  ): Promise<CompensationRecord | null> {
    return this.records.get(this.keyOf(key)) ?? null;
  }

  public async insertPending(input: CreateCompensationInput): Promise<CompensationInsertResult> {
    const composite = this.keyOf({
      merchantId: input.merchantId,
      isTest: input.isTest,
      externalOrderId: input.externalOrderId,
    });

    if (this.records.has(composite)) {
      return { status: 'UNIQUE_VIOLATION' };
    }

    const now = new Date();
    const record: CompensationRecord = {
      id: randomUUID(),
      merchantId: input.merchantId,
      externalOrderId: input.externalOrderId,
      projectId: input.projectId,
      bonosQuantity: input.bonosQuantity,
      amountCustomerCop: input.amountCustomerCop,
      costMerchantCop: input.costMerchantCop,
      currency: 'COP',
      fxRate: null,
      kgCo2Offset: null,
      status: 'PENDING',
      emailStatus: 'PENDING',
      customerEmail: input.customerEmail,
      customerFirstName: input.customerFirstName,
      customerLastName: input.customerLastName,
      certificateLanguage: input.certificateLanguage,
      payloadHash: input.payloadHash,
      requestPayload: input.requestPayload,
      isTest: input.isTest,
      certificateUrl: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.records.set(composite, record);
    return { status: 'CREATED', record };
  }

  public async markAsPublished(compensationId: string): Promise<Date | null> {
    for (const [key, rec] of this.records.entries()) {
      if (rec.id === compensationId) {
        const publishedAt = rec.publishedAt ?? new Date();
        this.records.set(key, { ...rec, publishedAt });
        return publishedAt;
      }
    }
    return null;
  }
}

describe('HTTP Server Integration (Fastify 5 + Hexagonal Wiring)', () => {
  const FIXED_NOW_MS = Date.UTC(2026, 11, 1, 15, 0, 0);
  const FIXED_TS = String(Math.floor(FIXED_NOW_MS / 1000));

  const LIVE_KEY = 'sta_live_demo_key_77a90f12c8b34';
  const LIVE_SECRET = 'test_secret_key_for_tienda_demo_sta_treetokens';
  const LIVE_SEED_ENC =
    'vault:v1:aes256gcm:dGVzdF9zZWNyZXRfa2V5X2Zvcl90aWVuZGFfZGVtb19zdGFfdHJlZXRva2Vucw==';

  const SANDBOX_KEY = 'sta_test_demo_key_44ef8912d1c99';
  const SANDBOX_SECRET = 'test_sandbox_secret_for_tienda_demo_sta_treetokens';
  const SANDBOX_SEED_ENC =
    'vault:v1:aes256gcm:dGVzdF9zYW5kYm94X3NlY3JldF9mb3JfdGllbmRhX2RlbW9fc3RhX3RyZWV0b2tlbnM=';

  const SUSPENDED_KEY = 'sta_live_suspended_key';

  let dbHealthy = true;
  let compRepo: InMemoryCompensationRepo;
  let eventPublisher: LocalEventPublisher;
  let app: FastifyInstance;

  beforeEach(async () => {
    dbHealthy = true;
    compRepo = new InMemoryCompensationRepo();
    eventPublisher = new LocalEventPublisher();

    const keys = new Map<string, MerchantAuthContext>([
      [
        LIVE_KEY,
        {
          apiKeyId: 'k-live',
          merchantId: 'm-demo',
          merchantCode: 'tienda-demo',
          merchantStatus: 'ACTIVE',
          costPerOffsetCop: 500,
          isTest: false,
          secretKeyEncrypted: LIVE_SEED_ENC,
        },
      ],
      [
        SANDBOX_KEY,
        {
          apiKeyId: 'k-sandbox',
          merchantId: 'm-demo',
          merchantCode: 'tienda-demo',
          merchantStatus: 'ACTIVE',
          costPerOffsetCop: 500,
          isTest: true,
          secretKeyEncrypted: SANDBOX_SEED_ENC,
        },
      ],
      [
        SUSPENDED_KEY,
        {
          apiKeyId: 'k-susp',
          merchantId: 'm-susp',
          merchantCode: 'tienda-suspendida',
          merchantStatus: 'SUSPENDED',
          costPerOffsetCop: 500,
          isTest: false,
          secretKeyEncrypted: LIVE_SEED_ENC,
        },
      ],
    ]);

    const merchantAuthRepo: MerchantAuthRepository = {
      findActiveKeyWithMerchant: async (apiKey: string) => keys.get(apiKey) ?? null,
    };

    const secretDecryptor = new LocalSecretDecryptor({ nodeEnv: 'test' });
    const authenticateMerchant = new AuthenticateMerchantUseCase({
      merchantAuthRepo,
      secretDecryptor,
      nowProvider: () => FIXED_NOW_MS,
    });
    const ingestCompensation = new IngestCompensationUseCase({
      compensationRepo: compRepo,
      eventPublisher,
    });
    const getCompensationStatus = new GetCompensationStatusUseCase(compRepo);

    app = buildServer({
      logLevel: 'silent',
      checkDatabase: async () => dbHealthy,
      authenticateMerchant,
      ingestCompensation,
      getCompensationStatus,
    });

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  function signHeaders(params: {
    apiKey: string;
    secret: string;
    method: 'GET' | 'POST';
    path: string;
    rawBody: string;
    timestamp?: string;
    overrideSignature?: string;
  }): Record<string, string> {
    const ts = params.timestamp ?? FIXED_TS;
    const sig =
      params.overrideSignature ??
      computeHmacSignature(params.secret, {
        timestamp: ts,
        method: params.method,
        requestPath: params.path,
        rawBody: params.rawBody,
      });

    return {
      'x-api-key': params.apiKey,
      'x-timestamp': ts,
      'x-signature': sig,
      ...(params.method === 'POST' ? { 'content-type': 'application/json' } : {}),
    };
  }

  it('GET /health returns 200 when DB is connected and 503 when disconnected', async () => {
    const okRes = await app.inject({ method: 'GET', url: '/health' });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toMatchObject({ status: 'ok', database: 'connected' });

    dbHealthy = false;
    const failRes = await app.inject({ method: 'GET', url: '/health' });
    expect(failRes.statusCode).toBe(503);
    expect(failRes.json()).toMatchObject({ status: 'degraded', database: 'disconnected' });
  });

  it('executes full lifecycle: Live 202, Idempotent 200, Conflict 409, Sandbox Coexistence 202, GET 200 & 404', async () => {
    const bodyObj = {
      external_order_id: 'ORD-1042',
      amount_customer_cop: 1000,
      bonos_quantity: 2,
      certificate_language: 'es',
      customer: {
        first_name: 'Juan',
        last_name: 'Pérez',
        email: 'juan@correo.com',
        country: 'CO',
      },
    };
    const rawBody = JSON.stringify(bodyObj);

    // 1. Live 202 Accepted
    const createRes = await app.inject({
      method: 'POST',
      url: '/v1/compensations',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody,
      }),
      payload: rawBody,
    });
    expect(createRes.statusCode).toBe(202);
    const createdJson = createRes.json<{
      compensation_id: string;
      status: string;
      cost_merchant_cop: number;
      fx_rate: number | null;
      kg_co2_offset: number | null;
      published_at: string | null;
      is_test: boolean;
    }>();
    expect(createdJson.status).toBe('PENDING');
    expect(createdJson.cost_merchant_cop).toBe(1000); // 500 * 2
    expect(createdJson.fx_rate).toBeNull();
    expect(createdJson.kg_co2_offset).toBeNull();
    expect(createdJson.published_at).not.toBeNull();
    expect(createdJson.is_test).toBe(false);
    expect(eventPublisher.getPublishedEvents()).toHaveLength(1);

    // 2. Idempotent retry with different JSON key order -> 200 OK
    const reorderedRawBody = JSON.stringify({
      customer: {
        country: 'CO',
        email: 'juan@correo.com',
        last_name: 'Pérez',
        first_name: 'Juan',
      },
      certificate_language: 'es',
      bonos_quantity: 2,
      amount_customer_cop: 1000,
      external_order_id: 'ORD-1042',
    });
    const retryRes = await app.inject({
      method: 'POST',
      url: '/v1/compensations',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody: reorderedRawBody,
      }),
      payload: reorderedRawBody,
    });
    expect(retryRes.statusCode).toBe(200);
    expect(retryRes.json<{ compensation_id: string }>().compensation_id).toBe(
      createdJson.compensation_id,
    );
    expect(eventPublisher.getPublishedEvents()).toHaveLength(1);

    // 3. Conflict 409 on mutated payload
    const conflictRaw = JSON.stringify({ ...bodyObj, amount_customer_cop: 9999 });
    const conflictRes = await app.inject({
      method: 'POST',
      url: '/v1/compensations',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody: conflictRaw,
      }),
      payload: conflictRaw,
    });
    expect(conflictRes.statusCode).toBe(409);

    // 4. Same external_order_id in Sandbox coexists -> 202 Accepted
    const sandboxRes = await app.inject({
      method: 'POST',
      url: '/v1/compensations',
      headers: signHeaders({
        apiKey: SANDBOX_KEY,
        secret: SANDBOX_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody,
      }),
      payload: rawBody,
    });
    expect(sandboxRes.statusCode).toBe(202);
    expect(sandboxRes.json<{ is_test: boolean }>().is_test).toBe(true);
    expect(eventPublisher.getPublishedEvents()).toHaveLength(2);

    // 5. Authenticated GET /v1/compensations/ORD-1042 -> 200 OK
    const getRes = await app.inject({
      method: 'GET',
      url: '/v1/compensations/ORD-1042',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'GET',
        path: '/v1/compensations/ORD-1042',
        rawBody: '',
      }),
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json<{ compensation_id: string }>().compensation_id).toBe(
      createdJson.compensation_id,
    );

    // 6. GET missing order -> 404 Not Found
    const notFoundRes = await app.inject({
      method: 'GET',
      url: '/v1/compensations/ORD-UNKNOWN',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'GET',
        path: '/v1/compensations/ORD-UNKNOWN',
        rawBody: '',
      }),
    });
    expect(notFoundRes.statusCode).toBe(404);
  });

  it('enforces security order: 401 on malformed JSON with bad signature, 400 on malformed JSON or extra fields after valid HMAC, 403 on suspended merchant', async () => {
    const brokenJson = '{"external_order_id": ';

    // Unauthenticated broken JSON -> 401 first
    const unauthBroken = await app.inject({
      method: 'POST',
      url: '/v1/compensations',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody: brokenJson,
        overrideSignature: '0'.repeat(64),
      }),
      payload: brokenJson,
    });
    expect(unauthBroken.statusCode).toBe(401);

    // Authenticated broken JSON -> 400 Bad Request
    const authBroken = await app.inject({
      method: 'POST',
      url: '/v1/compensations',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody: brokenJson,
      }),
      payload: brokenJson,
    });
    expect(authBroken.statusCode).toBe(400);
    expect(authBroken.json<{ error: { code: string } }>().error.code).toBe('MALFORMED_JSON');

    // Authenticated extra field (items) -> 400 Bad Request
    const extraFieldBody = JSON.stringify({
      external_order_id: 'ORD-EXTRA',
      amount_customer_cop: 500,
      items: [{ sku: 'A' }],
      customer: { first_name: 'A', last_name: 'B', email: 'a@b.co' },
    });
    const extraRes = await app.inject({
      method: 'POST',
      url: '/v1/compensations',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody: extraFieldBody,
      }),
      payload: extraFieldBody,
    });
    expect(extraRes.statusCode).toBe(400);

    // Suspended merchant -> 403 Forbidden
    const suspendedRes = await app.inject({
      method: 'POST',
      url: '/v1/compensations?utm=ignored',
      headers: signHeaders({
        apiKey: SUSPENDED_KEY,
        secret: LIVE_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody: extraFieldBody,
      }),
      payload: extraFieldBody,
    });
    expect(suspendedRes.statusCode).toBe(403);

    // Authenticated empty JSON body -> 400 MALFORMED_JSON
    const emptyBodyRes = await app.inject({
      method: 'POST',
      url: '/v1/compensations',
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'POST',
        path: '/v1/compensations',
        rawBody: '',
      }),
      payload: '',
    });
    expect(emptyBodyRes.statusCode).toBe(400);
    expect(emptyBodyRes.json<{ error: { code: string } }>().error.code).toBe('MALFORMED_JSON');

    // Authenticated GET with whitespace-only external_order_id -> 400 VALIDATION_ERROR
    const blankParamPath = '/v1/compensations/%20%20%20';
    const blankParamRes = await app.inject({
      method: 'GET',
      url: blankParamPath,
      headers: signHeaders({
        apiKey: LIVE_KEY,
        secret: LIVE_SECRET,
        method: 'GET',
        path: blankParamPath,
        rawBody: '',
      }),
    });
    expect(blankParamRes.statusCode).toBe(400);
    expect(blankParamRes.json<{ error: { code: string } }>().error.code).toBe('VALIDATION_ERROR');
  });
});
