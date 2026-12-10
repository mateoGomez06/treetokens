import 'dotenv/config';

import { computeHmacSignature } from '../src/domain/crypto/hmac-verifier';

const BASE_URL = process.env.INGESTION_API_URL ?? 'http://127.0.0.1:8080';

// Canonical seed credentials from database/seed.sql (tienda-demo)
const LIVE_API_KEY = 'sta_live_demo_key_77a90f12c8b34';
const LIVE_SECRET = 'test_secret_key_for_tienda_demo_sta_treetokens';

const SANDBOX_API_KEY = 'sta_test_demo_key_44ef8912d1c99';
const SANDBOX_SECRET = 'test_sandbox_secret_for_tienda_demo_sta_treetokens';

interface SignedRequestOptions {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly apiKey: string;
  readonly secret: string;
  readonly bodyObj?: unknown;
  readonly overrideTimestamp?: string;
  readonly overrideSignature?: string;
}

interface HttpCallResult {
  readonly status: number;
  readonly latencyMs: number;
  readonly body: unknown;
}

async function sendSignedRequest(options: SignedRequestOptions): Promise<HttpCallResult> {
  const rawBody = options.bodyObj === undefined ? '' : JSON.stringify(options.bodyObj);
  const timestamp = options.overrideTimestamp ?? String(Math.floor(Date.now() / 1000));
  const signature =
    options.overrideSignature ??
    computeHmacSignature(options.secret, {
      timestamp,
      method: options.method,
      requestPath: options.path,
      rawBody,
    });

  const headers: Record<string, string> = {
    'X-API-Key': options.apiKey,
    'X-Timestamp': timestamp,
    'X-Signature': signature,
  };

  if (options.method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }

  const start = performance.now();
  const response = await fetch(`${BASE_URL}${options.path}`, {
    method: options.method,
    headers,
    body: options.method === 'POST' ? rawBody : undefined,
  });
  const latencyMs = Number((performance.now() - start).toFixed(2));
  const body: unknown = await response.json().catch(() => null);

  return { status: response.status, latencyMs, body };
}

function assertStatus(name: string, actual: number, expected: number, latencyMs: number): void {
  const ok = actual === expected;
  const icon = ok ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name} -> HTTP ${actual} (expected ${expected}) [${latencyMs} ms]`);
  if (!ok) {
    throw new Error(`Scenario "${name}" failed: expected HTTP ${expected}, got ${actual}`);
  }
}

async function run(): Promise<void> {
  const runSuffix = `${Date.now()}`;
  const liveOrderId = `SIM-LIVE-${runSuffix}`;
  const sandboxOrderId = `SIM-TEST-${runSuffix}`;

  console.log(`\n=== Treetokens Ingestion API Store Simulator (${BASE_URL}) ===\n`);

  // Health check
  const healthRes = await fetch(`${BASE_URL}/health`);
  assertStatus('0. Health Check (GET /health)', healthRes.status, 200, 0);

  const validLivePayload = {
    external_order_id: liveOrderId,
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

  // 1. Live 202 Accepted
  const res1 = await sendSignedRequest({
    method: 'POST',
    path: '/v1/compensations',
    apiKey: LIVE_API_KEY,
    secret: LIVE_SECRET,
    bodyObj: validLivePayload,
  });
  assertStatus('1. Live Compensation Creation', res1.status, 202, res1.latencyMs);

  // 2. Sandbox 202 Accepted (same structure, sandbox key & defaults)
  const res2 = await sendSignedRequest({
    method: 'POST',
    path: '/v1/compensations',
    apiKey: SANDBOX_API_KEY,
    secret: SANDBOX_SECRET,
    bodyObj: {
      external_order_id: sandboxOrderId,
      amount_customer_cop: 500,
      customer: {
        first_name: 'Ana',
        last_name: 'Gómez',
        email: 'ana@sandbox.co',
      },
    },
  });
  assertStatus('2. Sandbox Compensation Creation', res2.status, 202, res2.latencyMs);

  // 3. Idempotent Retry 200 OK (same order, different key ordering)
  const reorderedLivePayload = {
    customer: {
      country: 'CO',
      email: 'juan@correo.com',
      last_name: 'Pérez',
      first_name: 'Juan',
    },
    certificate_language: 'es',
    bonos_quantity: 2,
    amount_customer_cop: 1000,
    external_order_id: liveOrderId,
  };
  const res3 = await sendSignedRequest({
    method: 'POST',
    path: '/v1/compensations',
    apiKey: LIVE_API_KEY,
    secret: LIVE_SECRET,
    bodyObj: reorderedLivePayload,
  });
  assertStatus('3. Idempotent Retry (Same Payload Hash)', res3.status, 200, res3.latencyMs);

  // 4. Conflict 409 (same external_order_id, modified amount)
  const res4 = await sendSignedRequest({
    method: 'POST',
    path: '/v1/compensations',
    apiKey: LIVE_API_KEY,
    secret: LIVE_SECRET,
    bodyObj: {
      ...validLivePayload,
      amount_customer_cop: 2500,
    },
  });
  assertStatus('4. Idempotency Conflict (Modified Payload)', res4.status, 409, res4.latencyMs);

  // 5. Extra field rejected 400 Bad Request (Zod .strict())
  const res5 = await sendSignedRequest({
    method: 'POST',
    path: '/v1/compensations',
    apiKey: LIVE_API_KEY,
    secret: LIVE_SECRET,
    bodyObj: {
      ...validLivePayload,
      external_order_id: `SIM-EXTRA-${runSuffix}`,
      items: [{ sku: 'SHIRT-001', qty: 1 }],
    },
  });
  assertStatus('5. Strict Zod Rejection (Extra items/sku field)', res5.status, 400, res5.latencyMs);

  // 6. Invalid HMAC signature 401 Unauthorized
  const res6 = await sendSignedRequest({
    method: 'POST',
    path: '/v1/compensations',
    apiKey: LIVE_API_KEY,
    secret: LIVE_SECRET,
    bodyObj: validLivePayload,
    overrideSignature: '0'.repeat(64),
  });
  assertStatus('6. Invalid HMAC Signature', res6.status, 401, res6.latencyMs);

  // 7. Expired Timestamp (> 300s) 401 Unauthorized
  const expiredTimestamp = String(Math.floor(Date.now() / 1000) - 600);
  const res7 = await sendSignedRequest({
    method: 'POST',
    path: '/v1/compensations',
    apiKey: LIVE_API_KEY,
    secret: LIVE_SECRET,
    bodyObj: validLivePayload,
    overrideTimestamp: expiredTimestamp,
  });
  assertStatus('7. Expired Timestamp Anti-Replay (±300s)', res7.status, 401, res7.latencyMs);

  // 8. Authenticated GET status 200 OK
  const res8 = await sendSignedRequest({
    method: 'GET',
    path: `/v1/compensations/${liveOrderId}`,
    apiKey: LIVE_API_KEY,
    secret: LIVE_SECRET,
  });
  assertStatus('8. Authenticated GET Compensation Status', res8.status, 200, res8.latencyMs);

  console.log('\nAll 8 store simulation scenarios PASSED!\n');
}

void run().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
