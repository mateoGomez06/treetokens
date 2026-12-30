import { PgFailureRepository } from '@/server/infrastructure/postgres/pg-failure.repository';
import { PgOrderReader } from '@/server/infrastructure/postgres/pg-order.reader';

import { type NewOrder, TestDatabase } from '../support/test-database';

const FIRST_PAGE = { after: null, limit: 50 } as const;

const UNCERTAIN: NewOrder = {
  status: 'FAILED',
  purchaseRequestedAt: '2026-12-10T15:00:00.000Z',
};

describe('Failures shown in the panel', () => {
  let database: TestDatabase;
  let failures: PgFailureRepository;
  let operatorId: string;

  async function createFailedOrder(order: NewOrder = { status: 'FAILED' }): Promise<string> {
    return database.createFailure(await database.createOrder('tienda-demo', order));
  }

  beforeAll(async () => {
    database = await TestDatabase.create('failures');
    failures = new PgFailureRepository(database.pool);
    operatorId = await database.createUser({ email: 'operador@example.com', password: 'x' });
  });

  afterAll(async () => database.close());

  beforeEach(async () =>
    database.pool.query('TRUNCATE compensations, dlq_events, admin_audit_log CASCADE'),
  );

  it('says what can be done with each one', async () => {
    const cases = [
      ['RETRY', await createFailedOrder()],
      ['RETRY', await createFailedOrder({ status: 'COMPLETED', emailStatus: 'FAILED', txId: '1' })],
      ['CONFIRM_PURCHASE', await createFailedOrder(UNCERTAIN)],
      ['CLOSE', await createFailedOrder({ status: 'COMPLETED' })],
      ['CLOSE', await database.createUnreadableNotice()],
    ] as const;

    for (const [action, id] of cases) {
      expect(await failures.findById(id)).toMatchObject({ action, resolution: null });
    }
    expect(await failures.countPending()).toEqual({ total: 5, retryable: 2, uncertain: 1 });
    expect(await failures.listRetryableIds(50)).toEqual([cases[0][1], cases[1][1]]);
    expect(await failures.listRetryableIds(1)).toEqual([cases[0][1]]);
  });

  it('explains the failure and hides the email in the list', async () => {
    const orderId = await database.createOrder('tienda-demo', {
      ...UNCERTAIN,
      externalOrderId: 'ORD-9',
      customerEmail: 'ana.ruiz@example.com',
      bonos: 2,
    });
    const id = await database.createFailure(orderId, {
      errorCode: 'PURCHASE_OUTCOME_UNKNOWN',
      step: 'UNCERTAIN_PURCHASE',
    });

    const page = await failures.list({ view: 'pendientes', ...FIRST_PAGE });
    expect(page.failures).toMatchObject([
      {
        id,
        attempts: 5,
        stepName: 'Confirmación de la compra',
        cause: { code: 'PURCHASE_OUTCOME_UNKNOWN' },
        order: {
          id: orderId,
          externalOrderId: 'ORD-9',
          merchantName: 'Tienda Demo S.A.S.',
          customerName: 'María Gómez',
        },
      },
    ]);
    expect(JSON.stringify(page)).not.toContain('ana.ruiz');

    const detail = await failures.findById(id);
    expect(detail).toMatchObject({
      purchase: {
        customerEmail: 'ana.ruiz@example.com',
        bonos: 2,
        costMerchantCop: 1000,
        vintageYear: 2019,
        kgCo2: 20,
        requestedAt: new Date('2026-12-10T15:00:00.000Z'),
      },
      originalData: { bonos_quantity: 2 },
    });
    expect(JSON.stringify(detail)).not.toContain('internal detail');
  });

  it('shows an unreadable notice as it arrived', async () => {
    const id = await database.createUnreadableNotice();

    expect(await failures.findById(id)).toMatchObject({
      order: null,
      purchase: null,
      stepName: 'Lectura del aviso',
      cause: { code: 'INVALID_EVENT' },
      originalData: { raw_body: '{roto' },
    });
    expect(await failures.findById('01900000-0000-7000-8000-000000000000')).toBeNull();
  });

  it('keeps the reason, the person and the date of a closed one, and leaves the order alone', async () => {
    const orderId = await database.createOrder('tienda-demo', { status: 'FAILED' });
    const id = await database.createFailure(orderId);

    const note = 'El comprador pidió la devolución';
    expect(await failures.close({ failureId: id, userId: operatorId, note })).toBe(true);

    expect(await failures.findById(id)).toMatchObject({
      action: null,
      resolution: {
        kind: 'CLOSED',
        note,
        resolvedBy: 'operador@example.com',
        resolvedAt: expect.any(Date),
      },
    });
    expect(await database.count('compensations', "id = $1 AND status = 'FAILED'", [orderId])).toBe(1);
    const log = await database.pool.query('SELECT * FROM admin_audit_log');
    expect(log.rows).toMatchObject([
      {
        user_id: operatorId,
        action: 'dlq.closed',
        entity_type: 'dlq_event',
        entity_id: id,
        changes: { compensation_id: orderId },
      },
    ]);
  });

  it('only one of two people closes it', async () => {
    const id = await createFailedOrder();
    const close = (note: string) => failures.close({ failureId: id, userId: operatorId, note });

    const results = await Promise.all([close('primer motivo'), close('segundo motivo')]);

    expect(results.sort()).toEqual([false, true]);
    expect(await database.count('admin_audit_log')).toBe(1);
  });

  it('separates pending from resolved, and tells a retry from a close', async () => {
    const pending = await createFailedOrder();
    const closed = await createFailedOrder();
    const reprocessed = await createFailedOrder();
    await failures.close({ failureId: closed, userId: operatorId, note: 'Orden de ensayo' });
    await database.pool.query(
      'UPDATE dlq_events SET is_resolved = true, resolved_at = now(), resolved_by = $2 WHERE id = $1',
      [reprocessed, operatorId],
    );

    const idsOf = async (view: 'pendientes' | 'resueltos' | 'todos') =>
      (await failures.list({ view, ...FIRST_PAGE })).failures.map(({ id }) => id);
    expect(await idsOf('pendientes')).toEqual([pending]);
    expect(await idsOf('resueltos')).toEqual([reprocessed, closed]);
    expect(await idsOf('todos')).toEqual([reprocessed, closed, pending]);
    expect((await failures.findById(reprocessed))?.resolution).toMatchObject({
      kind: 'REPROCESSED',
      note: null,
    });
  });

  it('goes through every page without repeating or skipping', async () => {
    const createdAt = '2026-12-10T15:00:00.000Z';
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const orderId = await database.createOrder('tienda-demo', { status: 'FAILED' });
      ids.unshift(await database.createFailure(orderId, { createdAt }));
    }

    const seen: string[] = [];
    let after: Parameters<typeof failures.list>[0]['after'] = null;
    do {
      const page = await failures.list({ view: 'pendientes', after, limit: 2 });
      seen.push(...page.failures.map(({ id }) => id));
      after = page.next;
    } while (after !== null);

    expect(seen).toEqual(ids);
  });

  it('connects the order with its last failure', async () => {
    const orders = new PgOrderReader(database.pool);
    const orderId = await database.createOrder('tienda-demo', { status: 'FAILED' });
    expect((await orders.findById(orderId))?.failureId).toBeNull();

    await database.createFailure(orderId, { createdAt: '2026-12-10T15:00:00.000Z' });
    const last = await database.createFailure(orderId, { createdAt: '2026-12-11T15:00:00.000Z' });

    expect((await orders.findById(orderId))?.failureId).toBe(last);
  });
});
