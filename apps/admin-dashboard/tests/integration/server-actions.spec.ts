import * as access from '@/server/actions/access.actions';
import * as failures from '@/server/actions/failures.actions';
import * as orders from '@/server/actions/orders.actions';
import { getContainer } from '@/server/container';
import * as failureQueries from '@/server/queries/failures.query';
import * as queries from '@/server/queries/orders.query';
import * as session from '@/server/session';

import { TestDatabase } from '../support/test-database';

const PASSWORD = 'una frase larga de prueba';
const OPERATOR = 'operador@example.com';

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
    ])('%s sends the person to the sign-in page', async (_case, call) => {
      await expect(call()).rejects.toThrow('REDIRECT /login');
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
});
