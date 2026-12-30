/**
 * Runs the 11 scenarios of specs/003-async-worker/quickstart.md (section 4) with the real
 * worker, PostgreSQL 18 and simulated third parties. It uses its own database, created
 * from scratch on every run, so it never touches other orders or accounts.
 */
import 'dotenv/config';

import assert from 'node:assert/strict';

import { describeError } from '../src/domain/error-detail';
import { loadEnv } from '../src/infrastructure/config/env';
import { TestDatabase } from '../tests/integration/helpers/test-database';
import {
  createWorkerHarness,
  OPERATOR_EMAIL,
  TEST_INBOX,
  type WorkerHarness,
} from '../tests/integration/helpers/worker-harness';

interface ScenarioContext {
  readonly database: TestDatabase;
  readonly worker: WorkerHarness;
  readonly merchantId: string;
}

interface Scenario {
  readonly name: string;
  readonly run: (context: ScenarioContext) => Promise<void>;
}

async function assertDelivered(context: ScenarioContext, orderId: string): Promise<void> {
  const { database, worker } = context;
  const order = await database.orderState(orderId);
  assert.equal(order.status, 'COMPLETED');
  assert.equal(order.email_status, 'SENT');
  assert.equal(worker.climateTrade.purchaseCount(orderId), 1, 'debe haber 1 compra');
  assert.equal(worker.mailer.sentCount(orderId), 1, 'debe haber 1 correo');
}

const scenarios: readonly Scenario[] = [
  {
    name: 'Orden de 2 bonos: 20 kg, +1.000 COP y 1 correo',
    run: async (context) => {
      const { database, worker, merchantId } = context;
      const orderId = await database.createOrder(merchantId, { bonosQuantity: 2 });
      await worker.processCompensation.execute(orderId);
      await assertDelivered(context, orderId);
      assert.equal(Number((await database.orderState(orderId)).kg_co2_offset), 20);
      assert.equal(await database.balance(merchantId), 1000);
      assert.deepEqual(worker.mailer.sent.map((message) => message.to), [TEST_INBOX]);
    },
  },
  {
    name: '100 órdenes avisadas 3 veces en paralelo: 100 compras, 100 cobros y 100 correos',
    run: async (context) => {
      const { database, worker, merchantId } = context;
      const ids = await Promise.all(Array.from({ length: 100 }, () => database.createOrder(merchantId)));
      await Promise.all([...ids, ...ids, ...ids].map((id) => worker.processCompensation.execute(id)));
      for (const id of ids) {
        await assertDelivered(context, id);
      }
      assert.equal(worker.climateTrade.totalPurchases, 100);
      assert.equal(await database.debitCount(merchantId), 100);
      assert.equal(await database.balance(merchantId), 50_000);
    },
  },
  {
    name: 'Orden sta_test_: completada sin compra, cobro ni correo',
    run: async ({ database, worker, merchantId }) => {
      const orderId = await database.createOrder(merchantId, { isTest: true });
      await worker.processCompensation.execute(orderId);
      assert.equal((await database.orderState(orderId)).status, 'COMPLETED');
      assert.equal(worker.climateTrade.totalPurchases, 0);
      assert.equal(await database.debitCount(merchantId), 0);
      assert.equal(worker.mailer.sent.length, 0);
    },
  },
  {
    name: 'Orden sin aviso: la toma el barrido',
    run: async (context) => {
      const orderId = await context.database.createOrder(context.merchantId);
      await context.worker.sweep.execute();
      await assertDelivered(context, orderId);
    },
  },
  {
    name: 'ClimateTrade caído y recuperado: se completa sola',
    run: async (context) => {
      const { database, worker, merchantId } = context;
      worker.climateTrade.purchaseBehavior = 'DOWN';
      const orderId = await database.createOrder(merchantId);
      await worker.sweepAfterEachWait(4);
      assert.equal((await database.orderState(orderId)).status, 'PROCESSING');
      worker.climateTrade.purchaseBehavior = 'OK';
      await worker.sweepAfterEachWait(1);
      await assertDelivered(context, orderId);
      assert.equal((await database.dlqEvents(orderId)).length, 0);
    },
  },
  {
    name: 'ClimateTrade caído para siempre: FAILED y 1 evento tras 5 intentos',
    run: async ({ database, worker, merchantId }) => {
      worker.climateTrade.purchaseBehavior = 'DOWN';
      const orderId = await database.createOrder(merchantId);
      await worker.sweepAfterEachWait(8);
      assert.equal((await database.orderState(orderId)).status, 'FAILED');
      assert.equal(worker.climateTrade.requests.length, 5);
      const events = await database.dlqEvents(orderId);
      assert.deepEqual(events.map((event) => event.retry_count), [5]);
      assert.equal(await database.debitCount(merchantId), 0);
    },
  },
  {
    name: 'Respuesta perdida después de comprar: 1 sola compra y revisión humana',
    run: async ({ database, worker, merchantId }) => {
      worker.climateTrade.purchaseBehavior = 'LOST_RESPONSE';
      worker.climateTrade.lookupBehavior = 'UNSUPPORTED';
      const orderId = await database.createOrder(merchantId);
      await worker.sweepAfterEachWait(8);
      assert.equal(worker.climateTrade.purchaseCount(orderId), 1);
      const events = await database.dlqEvents(orderId);
      assert.deepEqual(events.map((event) => event.error_code), ['PURCHASE_OUTCOME_UNKNOWN']);
      assert.equal(await database.debitCount(merchantId), 0);
    },
  },
  {
    name: 'Brevo caído: compra y cobro intactos, solo se repite el correo',
    run: async (context) => {
      const { database, worker, merchantId } = context;
      worker.mailer.behavior = 'DOWN';
      const orderId = await database.createOrder(merchantId);
      await worker.sweepAfterEachWait(3);
      assert.equal((await database.orderState(orderId)).status, 'COMPLETED');
      assert.equal(await database.balance(merchantId), 500);
      worker.mailer.behavior = 'OK';
      await worker.sweepAfterEachWait(1);
      await assertDelivered(context, orderId);
      assert.equal(await database.balance(merchantId), 500);
    },
  },
  {
    name: 'Reproceso desde contingencia: continúa desde el paso que falló',
    run: async (context) => {
      const { database, worker, merchantId } = context;
      worker.mailer.behavior = 'REJECTED';
      const orderId = await database.createOrder(merchantId);
      await worker.sweep.execute();
      const [event] = await database.dlqEvents(orderId);
      assert.ok(event, 'debe existir el evento');

      worker.mailer.behavior = 'OK';
      await worker.reprocess.execute({
        dlqEventId: event.id,
        operatorEmail: OPERATOR_EMAIL,
        outcome: null,
      });
      await worker.sweep.execute();
      await assertDelivered(context, orderId);
      assert.equal(await database.debitCount(merchantId), 1);
      assert.equal((await database.dlqEvents(orderId))[0]?.is_resolved, true);
    },
  },
  {
    name: 'Nombre <script> en el comprador: aparece como texto',
    run: async (context) => {
      const { database, worker, merchantId } = context;
      const orderId = await database.createOrder(merchantId, {
        customerFirstName: '<script>alert(1)</script>',
      });
      await worker.processCompensation.execute(orderId);
      await assertDelivered(context, orderId);
      const html = worker.mailer.sent[0]?.html ?? '';
      assert.ok(html.includes('&lt;script&gt;'), 'el nombre debe verse como texto');
      assert.ok(!html.includes('<script'), 'no debe haber etiquetas activas');
    },
  },
  {
    name: 'Configuración con datos de producción: el worker no arranca y explica el motivo',
    run: async () => {
      const valid = {
        APP_STAGE: 'preproduction',
        DATABASE_URL: 'postgresql://localhost/x',
        EMAIL_REDIRECT_TO: TEST_INBOX,
      };
      const productionValues = {
        APP_STAGE: 'production',
        CLIMATETRADE_BASE_URL: 'https://backend.climatetrade.com',
        CLIMATETRADE_INTEGRATION_CODE: 'Produccion',
        EMAIL_REDIRECT_TO: '',
      };
      for (const [name, value] of Object.entries(productionValues)) {
        assert.throws(() => loadEnv({ ...valid, [name]: value }), new RegExp(name));
      }
    },
  },
];

async function run(): Promise<void> {
  const database = await TestDatabase.create('simulation');
  let failures = 0;
  try {
    for (const [index, scenario] of scenarios.entries()) {
      let problem: string | null = null;
      try {
        await scenario.run({
          database,
          worker: createWorkerHarness(database),
          merchantId: await database.createMerchant(500),
        });
        assert.equal(await database.balanceDiscrepancies(), 0, 'los saldos no cuadran');
      } catch (error: unknown) {
        problem = describeError(error);
        failures += 1;
      }
      const label = `${String(index + 1).padStart(2)}. ${scenario.name}`;
      console.log(problem === null ? `[PASS] ${label}` : `[FAIL] ${label}\n       ${problem}`);
    }
  } finally {
    await database.close();
  }
  console.log(`\n${scenarios.length - failures} de ${scenarios.length} escenarios correctos`);
  process.exitCode = failures === 0 ? 0 : 1;
}

void run().catch((error: unknown) => {
  console.error(describeError(error));
  process.exitCode = 1;
});
