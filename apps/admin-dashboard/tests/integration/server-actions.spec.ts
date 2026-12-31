import * as access from '@/server/actions/access.actions';
import * as billing from '@/server/actions/billing.actions';
import * as failures from '@/server/actions/failures.actions';
import * as merchants from '@/server/actions/merchants.actions';
import * as orders from '@/server/actions/orders.actions';
import { getContainer } from '@/server/container';
import * as billingQueries from '@/server/queries/billing.query';
import * as failureQueries from '@/server/queries/failures.query';
import * as merchantQueries from '@/server/queries/merchants.query';
import * as queries from '@/server/queries/orders.query';
import * as session from '@/server/session';

import { TestDatabase } from '../support/test-database';

const PASSWORD = 'una frase larga de prueba';
const OPERATOR = 'operador@example.com';
const ADMIN = 'administradora@example.com';

/** What the browser would hold. */
const cookieJar = new Map<string, string>();
const setCookie = jest.fn((cookie: { name: string; value: string }) => {
  cookieJar.set(cookie.name, cookie.value);
});
/** Work that Next.js runs after the response is sent. */
let pendingWork: Promise<unknown>[] = [];

jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: setCookie,
  }),
}));
jest.mock('next/cache', () => ({ refresh: jest.fn() }));
jest.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT ${path}`);
  },
}));
jest.mock('next/server', () => ({
  after: (work: () => Promise<unknown>) => {
    pendingWork.push(work());
  },
}));

function formOf(values: Readonly<Record<string, string>>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    form.set(name, value);
  }
  return form;
}

describe('What the browser can call', () => {
  let database: TestDatabase;

  const noSearch = { orders: null, hasMore: false, text: '', error: null };

  async function signInAs(email = OPERATOR, password = PASSWORD): Promise<unknown> {
    return access.signIn({ email: '', error: null }, formOf({ email, password }));
  }

  beforeAll(async () => {
    database = await TestDatabase.create('actions');
    Object.assign(process.env, {
      APP_STAGE: 'preproduction',
      DATABASE_URL: database.url,
      PANEL_BASE_URL: 'http://localhost:3001',
      WORKER_BASE_URL: 'http://localhost:1',
      EMAIL_PROVIDER: 'mock',
      LOCAL_ENCRYPTION_KEY: 'ab'.repeat(32),
    });
  });

  afterAll(async () => {
    await getContainer().pool.end();
    await database.close();
  });

  beforeEach(async () => {
    cookieJar.clear();
    pendingWork = [];
    await database.pool.query('TRUNCATE users, user_sessions, user_access_tokens CASCADE');
    await database.createUser({ email: OPERATOR, password: PASSWORD });
  });

  describe('without a session', () => {
    it.each([
      ['the shell', () => queries.loadShell()],
      ['the summary', () => queries.loadSummary({})],
      ['the list', () => queries.loadOrderList({})],
      ['an order', () => queries.loadOrder('01900000-0000-7000-8000-000000000000')],
      ['the search', () => orders.searchOrders(noSearch, formOf({ texto: 'ORD-1' }))],
      ['the failures', () => failureQueries.loadFailureList({})],
      ['a failure', () => failureQueries.loadFailure('01900000-0000-7000-8000-000000000000')],
      ['a retry', () => failures.reprocessDlqEvent(formOf({}))],
      ['the retry of all', () => failures.reprocessPending()],
      ['closing a failure', () => failures.closeDlqEvent(formOf({}))],
      ['the accounts', () => billingQueries.loadBilling({})],
      ['a payment', () => billing.registerPayment(formOf({}))],
      ['an adjustment', () => billing.registerAdjustment(formOf({}))],
      ['the merchants', () => merchantQueries.loadMerchantList({})],
      ['a merchant', () => merchantQueries.loadMerchant('01900000-0000-7000-8000-000000000000')],
      ['a new merchant', () => merchants.createMerchant(formOf({}))],
      ['the change of a merchant', () => merchants.updateMerchant(formOf({}))],
      ['a suspension', () => merchants.setMerchantStatus(formOf({}))],
      ['a renewed key', () => merchants.renewApiKey(formOf({}))],
    ])('%s sends the person to the sign-in page', async (_case, call) => {
      await expect(call()).rejects.toThrow('REDIRECT /login');
    });

    it('the file of movements is not prepared', async () => {
      expect(await billingQueries.exportMovements({})).toBeNull();
    });

    it.each(['', 'inventada', 'A'.repeat(43)])("the cookie '%s' opens nothing", async (value) => {
      cookieJar.set('treetokens_session', value);

      expect(await session.findStaff()).toBeNull();
    });
  });

  describe('sign in', () => {
    it('opens the panel and protects the cookie', async () => {
      await expect(signInAs()).rejects.toThrow('REDIRECT /');

      expect(setCookie).toHaveBeenCalledWith(
        expect.objectContaining({ httpOnly: true, sameSite: 'lax', path: '/' }),
      );
      expect(await session.findStaff()).toMatchObject({ email: OPERATOR });
      expect((await queries.loadShell()).months).toHaveLength(1);
    });

    it('gives the same answer for a wrong password, an unknown email and bad data', async () => {
      const answers = [
        await signInAs(OPERATOR, 'equivocada'),
        await signInAs('nadie@example.com'),
        await signInAs('no es un correo'),
      ];

      const errors = answers.map((answer) => (answer as { error: string }).error);
      expect(new Set(errors)).toEqual(new Set(['El correo o la contraseña no son correctos.']));
      expect(cookieJar.size).toBe(0);
    });

    it('explains a database failure without closing anything', async () => {
      const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest
        .spyOn(getContainer().accounts, 'registerLoginAttempt')
        .mockRejectedValueOnce(new Error('connection refused'));

      expect(await signInAs()).toMatchObject({ error: expect.stringContaining('conectar') });
      expect(JSON.stringify(logged.mock.calls)).not.toContain(PASSWORD);
    });

    it('ends when the person signs out', async () => {
      await expect(signInAs()).rejects.toThrow('REDIRECT /');
      const token = cookieJar.get('treetokens_session') ?? '';

      await expect(access.signOut()).rejects.toThrow('REDIRECT /login');

      expect(cookieJar.get('treetokens_session')).toBe('');
      cookieJar.set('treetokens_session', token);
      expect(await session.findStaff()).toBeNull();
    });

    it('stays alive with real activity', async () => {
      await expect(signInAs()).rejects.toThrow('REDIRECT /');
      await database.pool.query("UPDATE user_sessions SET last_seen_at = now() - interval '20 min'");

      await session.recordActivity();

      expect(await database.count('user_sessions', "last_seen_at > now() - interval '1 min'")).toBe(
        1,
      );
    });
  });

  describe('password', () => {
    async function requestToken(): Promise<string> {
      const output = jest.spyOn(console, 'info').mockImplementation(() => undefined);
      await access.requestPasswordLink({ status: 'IDLE' }, formOf({ email: OPERATOR }));
      await Promise.all(pendingWork);
      return /codigo=([\w-]+)/.exec(String(output.mock.calls.at(-1)?.[0]))?.[1] ?? '';
    }

    it('answers the same whether the account exists or not', async () => {
      jest.spyOn(console, 'info').mockImplementation(() => undefined);
      const idle = { status: 'IDLE' } as const;

      const known = await access.requestPasswordLink(idle, formOf({ email: OPERATOR }));
      const unknown = await access.requestPasswordLink(idle, formOf({ email: 'x@example.com' }));
      await Promise.all(pendingWork);

      expect(known).toEqual({ status: 'SENT' });
      expect(unknown).toEqual(known);
    });

    it('rejects something that is not an email', async () => {
      expect(await access.requestPasswordLink({ status: 'IDLE' }, formOf({ email: 'x' }))).toEqual({
        status: 'INVALID_EMAIL',
      });
      expect(pendingWork).toHaveLength(0);
    });

    it('changes with the link', async () => {
      const token = await requestToken();
      const change = async (password: string, confirmation = password): Promise<unknown> =>
        access.setPassword(
          { status: 'IDLE', error: null },
          formOf({ token, password, confirmation }),
        );

      expect(await change('otra frase larga', 'distinta')).toMatchObject({
        error: expect.stringContaining('no son iguales'),
      });
      expect(await change('corta')).toMatchObject({ status: 'IDLE' });
      expect(await change('otra frase larga')).toEqual({ status: 'SAVED', error: null });
      expect(await change('otra frase larga')).toEqual({ status: 'LINK_INVALID', error: null });
      await expect(signInAs(OPERATOR, 'otra frase larga')).rejects.toThrow('REDIRECT /');
    });

    it('explains incomplete data and a database failure', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const idle = { status: 'IDLE', error: null } as const;
      expect(await access.setPassword(idle, formOf({}))).toMatchObject({
        error: expect.stringContaining('Revisa'),
      });

      jest
        .spyOn(getContainer().accounts, 'findPasswordLinkStaff')
        .mockRejectedValueOnce(new Error('connection refused'));
      const form = formOf({
        token: 'A'.repeat(43),
        password: 'otra frase larga',
        confirmation: 'otra frase larga',
      });
      expect(await access.setPassword(idle, form)).toMatchObject({
        error: expect.stringContaining('conectar'),
      });
    });

    it('does not fail for the person when the email cannot be sent', async () => {
      const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest
        .spyOn(getContainer().accounts, 'findActiveStaff')
        .mockRejectedValueOnce(new Error('connection refused'));

      const answer = await access.requestPasswordLink(
        { status: 'IDLE' },
        formOf({ email: OPERATOR }),
      );
      await Promise.all(pendingWork);

      expect(answer).toEqual({ status: 'SENT' });
      expect(JSON.stringify(logged.mock.calls)).not.toContain(OPERATOR);
    });
  });

  describe('orders, with a session', () => {
    beforeEach(async () => {
      await database.pool.query('TRUNCATE compensations CASCADE');
      await expect(signInAs()).rejects.toThrow('REDIRECT /');
    });

    it('shows the summary and the list of the month', async () => {
      const id = await database.createOrder('tienda-demo', { externalOrderId: 'ORD-1', bonos: 3 });

      const summary = await queries.loadSummary({});
      const list = await queries.loadOrderList({ comercio: 'tienda-demo' });

      expect(summary.totals.bonos).toBe(3);
      expect(summary.recent.orders).toHaveLength(1);
      expect(list.page.orders.map((order) => order.id)).toEqual([id]);
      expect(await queries.loadOrder(id)).toMatchObject({ externalOrderId: 'ORD-1' });
      expect(await queries.loadOrder('no-es-un-id')).toBeNull();
    });

    it('searches, and explains what is missing', async () => {
      await database.createOrder('tienda-demo', { externalOrderId: 'ORD-1' });

      expect(await orders.searchOrders(noSearch, formOf({ texto: ' ORD-1 ' }))).toMatchObject({
        orders: [{ externalOrderId: 'ORD-1' }],
        hasMore: false,
        error: null,
      });
      expect(await orders.searchOrders(noSearch, formOf({ texto: 'a' }))).toMatchObject({
        orders: null,
        error: 'Escribe al menos 3 caracteres.',
      });
      expect((await orders.searchOrders(noSearch, formOf({}))).error).not.toBeNull();
    });

    it('does not write the searched email in the logs', async () => {
      const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest
        .spyOn(getContainer().orders, 'search')
        .mockRejectedValueOnce(new Error('connection refused'));

      const state = await orders.searchOrders(noSearch, formOf({ texto: 'ana@example.com' }));

      expect(state.error).toMatch(/No pudimos buscar/);
      expect(JSON.stringify(logged.mock.calls)).not.toContain('ana@example.com');
    });
  });

  describe('failures, with a session', () => {
    let failureId: string;

    const answer = (changes: Readonly<Record<string, string>> = {}): FormData =>
      formOf({
        evento: failureId,
        comprada: 'si',
        referencia: ' CT-1 ',
        costo: '0,0506',
        moneda: 'usd',
        certificado: '',
        ...changes,
      });

    beforeEach(async () => {
      await database.pool.query('TRUNCATE compensations, dlq_events CASCADE');
      const orderId = await database.createOrder('tienda-demo', { status: 'FAILED' });
      failureId = await database.createFailure(orderId);
      await expect(signInAs()).rejects.toThrow('REDIRECT /');
    });

    afterEach(() => jest.restoreAllMocks());

    it('shows the list, one failure and the counter of the menu', async () => {
      expect(await failureQueries.loadFailureList({ estado: 'inventado' })).toMatchObject({
        view: 'pendientes',
        isFirstPage: true,
        pending: { total: 1, retryable: 1, uncertain: 0 },
        page: { failures: [{ id: failureId }] },
      });
      expect(await failureQueries.loadFailure(failureId)).toMatchObject({ action: 'RETRY' });
      expect(await failureQueries.loadFailure('no-es-un-id')).toBeNull();
      expect((await queries.loadShell()).pendingFailures).toBe(1);
    });

    it('asks the worker in the name of the person, with the purchase they found', async () => {
      const one = jest
        .spyOn(getContainer().reprocessFailures, 'one')
        .mockResolvedValue({ kind: 'REPROCESSED' });

      const results = [
        await failures.reprocessDlqEvent(formOf({ evento: failureId })),
        await failures.reprocessDlqEvent(formOf({ evento: failureId, comprada: 'no' })),
        await failures.reprocessDlqEvent(answer()),
        await failures.reprocessDlqEvent(answer({ certificado: 'https://x.example.com/1.pdf' })),
      ];

      expect(results.map(({ kind }) => kind)).toEqual(['DONE', 'DONE', 'DONE', 'DONE']);
      const purchase = {
        kind: 'PURCHASED',
        txId: 'CT-1',
        costAmount: 0.0506,
        costCurrency: 'USD',
        certificateUrl: null,
      };
      expect(one.mock.calls.map(([request]) => request)).toEqual(
        [
          null,
          { kind: 'NOT_PURCHASED' },
          purchase,
          { ...purchase, certificateUrl: 'https://x.example.com/1.pdf' },
        ].map((expected) => ({ failureId, operatorEmail: OPERATOR, answer: expected })),
      );
    });

    it.each([
      [{ evento: 'no-es-un-id' }, 'Revisa los datos.'],
      [{ comprada: 'tal vez' }, 'Responde si la compra aparece en ClimateTrade.'],
      [{ referencia: ' ' }, 'Escribe la referencia de la compra.'],
      [{ costo: '1.234,5' }, 'Escribe el costo solo con números, por ejemplo 0,05.'],
      [{ costo: '-1' }, 'Escribe el costo solo con números, por ejemplo 0,05.'],
      [{ moneda: 'pesos' }, 'Escribe la moneda con 3 letras, por ejemplo USD.'],
      [
        { certificado: 'javascript:alert(1)' },
        'El enlace del certificado debe empezar por https://',
      ],
    ])('explains the wrong answer %j without calling the worker', async (changes, message) => {
      const one = jest.spyOn(getContainer().reprocessFailures, 'one');

      expect(await failures.reprocessDlqEvent(answer(changes))).toEqual({ kind: 'ERROR', message });
      expect(one).not.toHaveBeenCalled();
    });

    it('explains the rejections of the worker', async () => {
      jest
        .spyOn(getContainer().reprocessFailures, 'one')
        .mockResolvedValueOnce({ kind: 'REJECTED', reason: 'OUTCOME_REQUIRED' })
        .mockResolvedValueOnce({ kind: 'REJECTED', reason: 'ALREADY_RESOLVED' });
      const form = formOf({ evento: failureId });

      expect((await failures.reprocessDlqEvent(form)).message).toMatch(/No se sabe si se compró/);
      expect((await failures.reprocessDlqEvent(form)).message).toBe('Otra persona ya lo resolvió.');
    });

    it('changes nothing when the worker is off, and says so', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      const one = await failures.reprocessDlqEvent(formOf({ evento: failureId }));
      const all = await failures.reprocessPending();

      expect(one).toMatchObject({ kind: 'ERROR', message: expect.stringMatching(/no responde/) });
      expect(all).toEqual({
        kind: 'ERROR',
        message: 'Ninguna orden volvió al proceso. 1 orden no se pudo devolver.',
      });
      expect(await database.count('dlq_events', 'is_resolved')).toBe(0);
    });

    it.each([
      [
        { returned: 1, failed: 0, remaining: 0, uncertain: 1 },
        {
          kind: 'DONE',
          message:
            '1 orden volvió al proceso. 1 orden espera que revises su compra en ClimateTrade.',
        },
      ],
      [
        { returned: 50, failed: 2, remaining: 7, uncertain: 0 },
        {
          kind: 'ERROR',
          message:
            '50 órdenes volvieron al proceso. 2 órdenes no se pudieron devolver. 7 órdenes siguen pendientes.',
        },
      ],
    ])('sums up the retry of all: %j', async (result, expected) => {
      jest.spyOn(getContainer().reprocessFailures, 'allPending').mockResolvedValueOnce(result);

      expect(await failures.reprocessPending()).toEqual(expected);
    });

    it('closes with a reason, once', async () => {
      const close = (motivo: string) =>
        failures.closeDlqEvent(formOf({ evento: failureId, motivo }));

      expect((await close('corto')).message).toBe('Escribe el motivo con al menos 10 caracteres.');
      expect((await close('x'.repeat(501))).message).toMatch(/demasiado largo/);
      expect(await failures.closeDlqEvent(formOf({ evento: failureId }))).toMatchObject({
        kind: 'ERROR',
        message: 'Escribe el motivo.',
      });
      expect(await failures.closeDlqEvent(formOf({ evento: 'x' }))).toMatchObject({
        kind: 'ERROR',
      });
      expect(await close('El comprador ya no lo quiere')).toMatchObject({ kind: 'DONE' });
      expect(await close('El comprador ya no lo quiere')).toEqual({
        kind: 'ERROR',
        message: 'Otra persona ya lo resolvió.',
      });
    });

    it('explains a database failure', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const { failures: repository, reprocessFailures } = getContainer();
      const offline = new Error('connection refused');
      jest.spyOn(repository, 'close').mockRejectedValueOnce(offline);
      jest.spyOn(reprocessFailures, 'one').mockRejectedValueOnce(offline);
      jest.spyOn(reprocessFailures, 'allPending').mockRejectedValueOnce(offline);

      const answers = [
        await failures.closeDlqEvent(formOf({ evento: failureId, motivo: 'Un motivo cualquiera' })),
        await failures.reprocessDlqEvent(formOf({ evento: failureId })),
        await failures.reprocessPending(),
      ];

      for (const { kind, message } of answers) {
        expect([kind, message]).toEqual(['ERROR', expect.stringContaining('conectar')]);
      }
    });
  });

  describe('billing, with a session', () => {
    let merchantId: string;

    const payment = (changes: Readonly<Record<string, string>> = {}): FormData =>
      formOf({ comercio: merchantId, valor: '60.000', referencia: ' BANCO  1 ', ...changes });

    const adjustment = (changes: Readonly<Record<string, string>> = {}): FormData =>
      formOf({
        comercio: merchantId,
        valor: '10.000',
        sentido: 'DEBIT',
        motivo: 'Cobro que faltaba',
        referencia: '3f0c9a52-6f0e-4b1c-9b53-0d6a3a3a1f10',
        ...changes,
      });

    beforeAll(async () => {
      merchantId = await database.createMerchant('cuenta', 'Cuenta S.A.S.');
    });

    beforeEach(async () => {
      await database.clearLedger();
      await database.addDebt(merchantId, 100_000);
      await database.createUser({ email: ADMIN, password: PASSWORD, role: 'SUPERADMIN' });
      await expect(signInAs()).rejects.toThrow('REDIRECT /');
    });

    afterEach(() => jest.restoreAllMocks());

    it('shows every account, and filters by merchant', async () => {
      const all = await billingQueries.loadBilling({});
      const one = await billingQueries.loadBilling({ comercio: 'cuenta' });

      expect(all.statements).toHaveLength(all.accounts.length);
      expect(one.statements).toMatchObject([{ code: 'cuenta', closingCop: 100_000 }]);
      expect(one.accounts).toHaveLength(all.accounts.length);
      expect(one.page.entries).toHaveLength(1);
      expect(one.canAdjust).toBe(false);
    });

    it('prepares the file with a safe name', async () => {
      const file = await billingQueries.exportMovements({ mes: '2026-10', comercio: 'a"b' });

      expect(file?.fileName).toBe('movimientos-2026-10-a_b.csv');
      const month = await billingQueries.exportMovements({});
      expect(month?.fileName).toMatch(/^movimientos-20\d{2}-\d{2}\.csv$/);
      expect(month?.content).toContain('Cuenta S.A.S.;Cobro;');
    });

    it('registers a payment and explains the repeated one', async () => {
      expect(await billing.registerPayment(payment())).toEqual({
        kind: 'DONE',
        message: 'Pago de $60.000 registrado. Saldo de Cuenta S.A.S.: $40.000.',
      });

      const repeated = await billing.registerPayment(payment({ referencia: 'banco 1' }));
      expect(repeated.kind).toBe('ERROR');
      expect(repeated.message).toMatch(
        /^La referencia BANCO 1 ya está registrada para Cuenta S\.A\.S\.: \$60\.000, el .+, por operador@example\.com\. No se registró otra vez\.$/,
      );
    });

    it('asks again when the payment is above the debt', async () => {
      const above = { valor: '150.000' };

      expect(await billing.registerPayment(payment(above))).toMatchObject({
        kind: 'ERROR',
        message: expect.stringContaining('ahora es $100.000'),
      });
      expect(await billing.registerPayment(payment({ ...above, aFavor: 'si' }))).toEqual({
        kind: 'DONE',
        message: 'Pago de $150.000 registrado. Saldo de Cuenta S.A.S.: $50.000 a favor.',
      });
    });

    it.each([
      [{ comercio: '' }, 'Elige el comercio.'],
      [{ comercio: '01900000-0000-7000-8000-000000000000' }, 'Ese comercio ya no existe.'],
      [{ valor: '60,5' }, 'Escribe el valor en pesos enteros, por ejemplo 60.000.'],
      [{ valor: '0' }, 'Escribe el valor en pesos enteros, por ejemplo 60.000.'],
      [{ referencia: '  ' }, 'Escribe la referencia del pago.'],
      [{ referencia: 'x'.repeat(101) }, 'La referencia es demasiado larga.'],
      [{ referencia: 'a\u0000b' }, 'La referencia tiene caracteres que no se pueden guardar.'],
    ])('explains the wrong payment %j', async (changes, message) => {
      expect(await billing.registerPayment(payment(changes))).toEqual({ kind: 'ERROR', message });
    });

    it('refuses fields it does not know', async () => {
      const form = payment({ registered_by: 'otra persona' });

      expect((await billing.registerPayment(form)).kind).toBe('ERROR');
      expect(await database.count('merchant_ledger')).toBe(1);
    });

    it('does not let an operator adjust an account', async () => {
      await expect(billing.registerAdjustment(adjustment())).rejects.toThrow('billing.adjust');

      expect(await database.count('merchant_ledger')).toBe(1);
    });

    it('lets an administrator adjust it, with a reason and once', async () => {
      await expect(signInAs(ADMIN)).rejects.toThrow('REDIRECT /');
      const adjust = async (changes?: Readonly<Record<string, string>>) =>
        billing.registerAdjustment(adjustment(changes));

      expect((await billingQueries.loadBilling({})).canAdjust).toBe(true);
      expect((await adjust({ motivo: 'corto' })).message).toMatch(/al menos 10 caracteres/);
      expect((await adjust({ sentido: 'otro' })).message).toMatch(/sube o baja/);
      expect((await adjust({ referencia: 'x' })).message).toMatch(/ábrelo de nuevo/);
      expect(await adjust()).toEqual({
        kind: 'DONE',
        message: 'Ajuste de $10.000 registrado. Saldo de Cuenta S.A.S.: $110.000.',
      });
      expect((await adjust()).message).toMatch(/^Este ajuste ya está registrado/);
    });

    it('explains a database failure without saying that it was registered', async () => {
      const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest
        .spyOn(getContainer().ledger, 'register')
        .mockRejectedValueOnce(new Error('connection refused'));

      expect(await billing.registerPayment(payment())).toMatchObject({
        kind: 'ERROR',
        message: expect.stringContaining('antes de repetir'),
      });
      expect(JSON.stringify(logged.mock.calls)).not.toContain('BANCO');
    });
  });

  describe('merchants, with a session', () => {
    let merchantId: string;

    const creation = (changes: Readonly<Record<string, string>> = {}): FormData =>
      formOf({
        codigo: ' Tienda-Verde ',
        nombre: ' Tienda Verde S.A.S. ',
        correo: ' ana@example.com ',
        tarifa: '1.500',
        ...changes,
      });

    const edition = (changes: Readonly<Record<string, string>> = {}): FormData =>
      formOf({
        comercio: merchantId,
        nombre: 'Editable',
        correo: 'comercio@example.com',
        tarifa: '700',
        nombreVisto: 'Editable',
        correoVisto: 'comercio@example.com',
        tarifaVista: '500',
        ...changes,
      });

    const renewal = (changes: Readonly<Record<string, string>> = {}): FormData =>
      formOf({ comercio: merchantId, tipo: 'real', llaveVista: '', anterior: '24h', ...changes });

    const suspension = (estadoVisto: string): FormData =>
      formOf({ comercio: merchantId, estadoVisto });

    beforeEach(async () => {
      await database.pool.query("DELETE FROM merchant_api_keys WHERE api_key LIKE 'sta_live_e%'");
      await database.pool.query("DELETE FROM merchants WHERE code IN ('editable')");
      merchantId = await database.createMerchant('editable', 'Editable');
      await database.createUser({ email: ADMIN, password: PASSWORD, role: 'SUPERADMIN' });
      await expect(signInAs(ADMIN)).rejects.toThrow('REDIRECT /');
    });

    afterEach(() => jest.restoreAllMocks());

    it('creates one and shows its two keys, only this time', async () => {
      const created = await merchants.createMerchant(creation());

      expect(created).toEqual({
        kind: 'ISSUED',
        credentials: [
          {
            apiKey: expect.stringMatching(/^sta_live_tiendaverd_/),
            secret: expect.stringMatching(/^sk_live_/),
            isTest: false,
          },
          {
            apiKey: expect.stringMatching(/^sta_test_tiendaverd_/),
            secret: expect.stringMatching(/^sk_test_/),
            isTest: true,
          },
        ],
      });
      const list = await merchantQueries.loadMerchantList({});
      const own = list.merchants.find(({ code }) => code === 'tienda-verde');
      expect(own).toMatchObject({
        name: 'Tienda Verde S.A.S.',
        contactEmail: 'ana@example.com',
        rateCop: 1500,
      });
      const found = await merchantQueries.loadMerchant(own?.id ?? '');
      expect(found?.merchant.keys).toHaveLength(2);
      expect(JSON.stringify([list, found])).not.toMatch(/sk_(live|test)_|aes256gcm/);
      expect(await merchants.createMerchant(creation())).toEqual({
        kind: 'ERROR',
        message: 'El código tienda-verde ya es de otro comercio. Elige otro.',
      });
    });

    it.each([
      [{ codigo: 'ab' }, 'El código necesita al menos 3 caracteres.'],
      [{ codigo: 'a'.repeat(51) }, 'El código es demasiado largo: usa máximo 50 caracteres.'],
      [{ codigo: 'tienda_ñ' }, /^El código solo puede tener letras sin tilde/],
      [{ codigo: '-tienda' }, /^El código solo puede tener letras sin tilde/],
      [{ nombre: ' ' }, 'Escribe el nombre del comercio.'],
      [{ nombre: 'x'.repeat(256) }, 'El nombre es demasiado largo.'],
      [{ nombre: 'a\u0000b' }, 'El nombre tiene caracteres que no se pueden guardar.'],
      [{ correo: 'ana' }, 'Escribe un correo válido.'],
      [{ tarifa: '0' }, 'Escribe la tarifa en pesos enteros, entre 1 y 1.000.000.'],
      [{ tarifa: '1.000.001' }, 'Escribe la tarifa en pesos enteros, entre 1 y 1.000.000.'],
    ])('explains the wrong data %j', async (changes, message) => {
      const before = await database.count('merchants');

      expect(await merchants.createMerchant(creation(changes))).toEqual({
        kind: 'ERROR',
        message: typeof message === 'string' ? message : expect.stringMatching(message),
      });
      expect(await database.count('merchants')).toBe(before);
    });

    it('refuses fields it does not know', async () => {
      const form = edition({ current_balance_cop: '0' });

      expect(await merchants.updateMerchant(form)).toEqual({
        kind: 'ERROR',
        message: 'Revisa los datos.',
      });
      expect((await merchantQueries.loadMerchant(merchantId))?.merchant.rateCop).toBe(500);
    });

    it.each<[Readonly<Record<string, string>>]>([
      [{ comercio: 'x' }],
      [{ tarifaVista: 'x' }],
    ])('changes nothing with %j', async (changes) => {
      expect(await merchants.updateMerchant(edition(changes))).toEqual({
        kind: 'ERROR',
        message: 'Revisa los datos.',
      });
    });

    it('changes the data once, and warns when someone else did it first', async () => {
      expect(await merchants.updateMerchant(edition({ tarifa: '500' }))).toEqual({
        kind: 'ERROR',
        message: 'No cambiaste ningún dato.',
      });
      expect(await merchants.updateMerchant(edition())).toEqual({
        kind: 'DONE',
        message: 'Los datos quedaron guardados.',
      });
      expect(await merchants.updateMerchant(edition({ tarifa: '900' }))).toMatchObject({
        kind: 'ERROR',
        message: expect.stringMatching(/^Otra persona cambió estos datos/),
      });
      expect((await merchantQueries.loadMerchant(merchantId))?.merchant.rateCop).toBe(700);
    });

    it('renews a key, and warns when someone else did it first', async () => {
      const first = await merchants.renewApiKey(renewal());

      expect(first).toMatchObject({ kind: 'ISSUED', credentials: [{ isTest: false }] });
      expect(await merchants.renewApiKey(renewal())).toEqual({
        kind: 'ERROR',
        message: 'Otra persona ya renovó esta llave. No se creó otra: revisa la actual.',
      });
      const key = (await merchantQueries.loadMerchant(merchantId))?.merchant.keys[0];
      expect(
        await merchants.renewApiKey(renewal({ llaveVista: key?.id ?? '', anterior: 'anular' })),
      ).toMatchObject({ kind: 'ISSUED' });
      expect((await merchantQueries.loadMerchant(merchantId))?.merchant.keys).toHaveLength(1);
    });

    it.each([
      [{ anterior: 'otra' }, 'Elige qué pasa con la llave anterior.'],
      [{ tipo: 'otro' }, 'Revisa los datos.'],
      [{ llaveVista: 'x' }, 'Revisa los datos.'],
      [{ comercio: 'x' }, 'Revisa los datos.'],
    ])('creates no key with %j', async (changes, message) => {
      expect(await merchants.renewApiKey(renewal(changes))).toEqual({ kind: 'ERROR', message });
    });

    it('lets an operator see and suspend, and nothing else', async () => {
      await expect(signInAs()).rejects.toThrow('REDIRECT /');

      expect((await merchantQueries.loadMerchantList({})).canManage).toBe(false);
      expect((await merchantQueries.loadMerchant(merchantId))?.canManage).toBe(false);
      for (const forbidden of [
        async () => merchants.createMerchant(creation({ codigo: 'del-operador' })),
        async () => merchants.updateMerchant(edition()),
        async () => merchants.renewApiKey(renewal()),
      ]) {
        await expect(forbidden()).rejects.toThrow('merchants.manage');
      }
      expect(await database.count('merchants', "code = 'del-operador'")).toBe(0);

      expect(await merchants.setMerchantStatus(suspension('ACTIVE'))).toEqual({
        kind: 'DONE',
        message: 'El comercio quedó suspendido: sus órdenes nuevas se rechazan.',
      });
      expect(await merchantQueries.loadMerchantList({ estado: 'suspendidos' })).toMatchObject({
        view: 'suspendidos',
        counts: { suspendidos: 1 },
        merchants: [{ id: merchantId }],
      });
      expect((await merchants.setMerchantStatus(suspension('ACTIVE'))).message).toBe(
        'Otra persona ya cambió el estado de este comercio.',
      );
      expect((await merchants.setMerchantStatus(suspension('SUSPENDED'))).message).toBe(
        'El comercio está activo: ya puede enviar órdenes.',
      );
      expect((await merchants.setMerchantStatus(suspension('INACTIVE'))).kind).toBe('ERROR');
    });

    it('does not find what is not a merchant', async () => {
      expect(await merchantQueries.loadMerchant('no-es-un-id')).toBeNull();
      expect(
        await merchantQueries.loadMerchant('01900000-0000-7000-8000-000000000000'),
      ).toBeNull();
    });

    it('explains a failure without writing data or secrets in the logs', async () => {
      const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const { merchants: repository } = getContainer();
      const offline = new Error('connection refused');
      jest.spyOn(repository, 'create').mockRejectedValueOnce(offline);
      jest.spyOn(repository, 'update').mockRejectedValueOnce(offline);
      jest.spyOn(repository, 'changeStatus').mockRejectedValueOnce(offline);
      jest.spyOn(repository, 'renewKey').mockRejectedValueOnce(offline);

      const answers = [
        await merchants.createMerchant(creation({ codigo: 'sin-conexion' })),
        await merchants.updateMerchant(edition()),
        await merchants.setMerchantStatus(suspension('ACTIVE')),
        await merchants.renewApiKey(renewal()),
      ];

      for (const answer of answers) {
        expect(answer).toEqual({ kind: 'ERROR', message: expect.stringContaining('conectar') });
      }
      expect(logged).toHaveBeenCalledTimes(4);
      expect(JSON.stringify(logged.mock.calls)).not.toMatch(/sk_|sta_|example\.com/);
    });
  });
});
