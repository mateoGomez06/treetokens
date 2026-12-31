import { loadEnv } from '@/server/infrastructure/config/env';
import {
  BrevoAccountMailer,
  ConsoleAccountMailer,
} from '@/server/infrastructure/email/account-mailers';
import { HttpWorkerClient } from '@/server/infrastructure/worker/http-worker-client';

const LOCAL_ENV = {
  APP_STAGE: 'preproduction',
  DATABASE_URL: 'postgresql://user:secreto@localhost:5433/db',
  PANEL_BASE_URL: 'http://localhost:3001',
  WORKER_BASE_URL: 'http://localhost:8081',
  LOCAL_ENCRYPTION_KEY: 'ab'.repeat(32),
};

const CLOUD_ENV = {
  ...LOCAL_ENV,
  PANEL_BASE_URL: 'https://panel.example.com',
  WORKER_BASE_URL: 'https://worker.example.com',
  WORKER_AUTH: 'google',
  EMAIL_PROVIDER: 'brevo',
  BREVO_API_KEY: 'clave',
  EMAIL_SENDER_ADDRESS: 'panel@example.com',
  SECRETS_PROVIDER: 'kms',
  GCP_KMS_KEY_NAME: 'projects/p/locations/l/keyRings/r/cryptoKeys/k',
};

describe('configuration', () => {
  it('has safe defaults for local work', () => {
    expect(loadEnv(LOCAL_ENV)).toMatchObject({ EMAIL_PROVIDER: 'mock', DB_POOL_MAX: 10 });
  });

  it('accepts a complete cloud setup', () => {
    expect(loadEnv(CLOUD_ENV).EMAIL_PROVIDER).toBe('brevo');
  });

  it.each([
    ['production', { ...LOCAL_ENV, APP_STAGE: 'production' }, /APP_STAGE/],
    ['no stage', { ...LOCAL_ENV, APP_STAGE: undefined }, /APP_STAGE/],
    ['no database', { ...LOCAL_ENV, DATABASE_URL: undefined }, /DATABASE_URL/],
    ['no address', { ...LOCAL_ENV, PANEL_BASE_URL: undefined }, /PANEL_BASE_URL/],
    ['http in the cloud', { ...CLOUD_ENV, PANEL_BASE_URL: 'http://panel.example.com' }, /https/],
    ['simulated email in the cloud', { ...CLOUD_ENV, EMAIL_PROVIDER: 'mock' }, /EMAIL_PROVIDER/],
    ['no worker', { ...LOCAL_ENV, WORKER_BASE_URL: undefined }, /WORKER_BASE_URL/],
    [
      'a local panel that would change orders in the cloud',
      { ...LOCAL_ENV, WORKER_BASE_URL: 'https://worker.example.com', WORKER_AUTH: 'google' },
      /WORKER_BASE_URL/,
    ],
    ['a cloud worker without identity', { ...CLOUD_ENV, WORKER_AUTH: 'none' }, /WORKER_AUTH/],
    [
      'http to the cloud worker',
      { ...CLOUD_ENV, WORKER_BASE_URL: 'http://worker.example.com' },
      /WORKER_BASE_URL: debe usar https/,
    ],
    ['Brevo without a key', { ...CLOUD_ENV, BREVO_API_KEY: ' ' }, /BREVO_API_KEY/],
    ['no key to encrypt', { ...LOCAL_ENV, LOCAL_ENCRYPTION_KEY: '' }, /LOCAL_ENCRYPTION_KEY/],
    ['a short key', { ...LOCAL_ENV, LOCAL_ENCRYPTION_KEY: 'abcd' }, /LOCAL_ENCRYPTION_KEY/],
    [
      'secrets encrypted with a file in the cloud',
      { ...CLOUD_ENV, SECRETS_PROVIDER: 'local' },
      /SECRETS_PROVIDER/,
    ],
    [
      'a local address inside Google Cloud',
      { ...LOCAL_ENV, K_SERVICE: 'panel' },
      /SECRETS_PROVIDER/,
    ],
    ['KMS on this computer', { ...LOCAL_ENV, SECRETS_PROVIDER: 'kms' }, /SECRETS_PROVIDER/],
    ['a wrong KMS key', { ...CLOUD_ENV, GCP_KMS_KEY_NAME: 'mi-llave' }, /GCP_KMS_KEY_NAME/],
  ])('refuses %s', (_case, env, message) => {
    expect(() => loadEnv(env)).toThrow(message);
  });

  it('never repeats a value in the error, because it could be a secret', () => {
    const env = { ...LOCAL_ENV, APP_STAGE: 'x', DB_POOL_MAX: 'secreto' };
    expect(() => loadEnv(env)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secreto') }),
    );
    expect(() => loadEnv({ ...LOCAL_ENV, LOCAL_ENCRYPTION_KEY: 'secreto' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secreto') }),
    );
  });
});

describe('password email', () => {
  const message = { to: 'ana@example.com', url: 'https://panel.example.com/crear#codigo=abc' };

  it('goes to the person only, with the link', async () => {
    const fetchFn = jest.fn().mockResolvedValue(new Response('{}', { status: 201 }));
    const mailer = new BrevoAccountMailer({
      apiKey: 'clave',
      sender: { name: 'STA', email: 'panel@example.com' },
      fetchFn,
    });

    await mailer.sendPasswordLink(message);

    const [url, request] = fetchFn.mock.calls[0];
    const body = JSON.parse(request.body);
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(body.to).toEqual([{ email: message.to }]);
    expect(body.htmlContent).toContain(message.url);
    expect(body.textContent).toContain(message.url);
  });

  it('reports a rejection without personal data', async () => {
    const mailer = new BrevoAccountMailer({
      apiKey: 'clave',
      sender: { name: 'STA', email: 'panel@example.com' },
      fetchFn: jest.fn().mockResolvedValue(new Response('ana@example.com', { status: 401 })),
    });

    await expect(mailer.sendPasswordLink(message)).rejects.toThrow(
      'Brevo respondió 401 al enviar un enlace de contraseña',
    );
  });

  it('shows the link in the console during local work', async () => {
    const output = jest.spyOn(console, 'info').mockImplementation(() => undefined);

    await new ConsoleAccountMailer().sendPasswordLink(message);

    expect(output).toHaveBeenCalledWith(expect.stringContaining(message.url));
  });
});

describe('worker client', () => {
  const request = {
    failureId: '01900000-0000-7000-8000-000000000000',
    operatorEmail: 'operador@example.com',
    answer: { kind: 'NOT_PURCHASED' },
  } as const;

  const answering = (status: number, body: unknown) =>
    jest.fn().mockResolvedValue(Response.json(body, { status }));

  function reprocessWith(fetchFn: jest.Mock, auth: 'none' | 'google' = 'none') {
    const baseUrl = 'https://worker.example.com/';
    return new HttpWorkerClient({ baseUrl, auth, fetchFn }).reprocess(request);
  }

  it('sends who asks and what they found', async () => {
    const fetchFn = answering(200, {});

    expect(await reprocessWith(fetchFn)).toEqual({ kind: 'REPROCESSED' });

    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(
      'https://worker.example.com/admin/dlq-events/01900000-0000-7000-8000-000000000000/reprocess',
    );
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(JSON.parse(init.body)).toEqual({
      operatorEmail: request.operatorEmail,
      outcome: { kind: 'NOT_PURCHASED' },
    });
  });

  it('proves its identity to the worker in the cloud', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(new Response('token-de-google'))
      .mockResolvedValueOnce(Response.json({}));

    expect(await reprocessWith(fetchFn, 'google')).toEqual({ kind: 'REPROCESSED' });

    const [identity, call] = fetchFn.mock.calls;
    expect(identity[0]).toContain('audience=https%3A%2F%2Fworker.example.com');
    expect(identity[1].headers).toEqual({ 'Metadata-Flavor': 'Google' });
    expect(call[1].headers.Authorization).toBe('Bearer token-de-google');
  });

  it('passes on the reason of a rejection', async () => {
    expect(await reprocessWith(answering(409, { error: 'OUTCOME_REQUIRED' }))).toEqual({
      kind: 'REJECTED',
      reason: 'OUTCOME_REQUIRED',
    });
  });

  it.each([
    ['an internal failure', answering(503, { error: 'SERVICE_UNAVAILABLE' }), 'none'],
    ['something that is not JSON', jest.fn(async () => new Response('x', { status: 502 })), 'none'],
    ['no connection', jest.fn(async () => Promise.reject(new TypeError('fetch failed'))), 'none'],
    ['no identity', jest.fn(async () => new Response('', { status: 404 })), 'google'],
  ] as const)('says it got no answer after %s', async (_case, fetchFn, auth) => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await reprocessWith(fetchFn, auth)).toEqual({ kind: 'NO_ANSWER' });
    expect(JSON.stringify(logged.mock.calls)).not.toContain(request.operatorEmail);
  });
});
