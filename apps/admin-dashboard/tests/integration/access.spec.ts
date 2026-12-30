import { createAccessToken, hashAccessToken } from '@/server/application/access-token';
import { RequestPasswordLinkUseCase } from '@/server/application/use-cases/request-password-link.use-case';
import { SetPasswordUseCase } from '@/server/application/use-cases/set-password.use-case';
import { SignInUseCase } from '@/server/application/use-cases/sign-in.use-case';
import { PgAccountRepository } from '@/server/infrastructure/postgres/pg-account.repository';
import { BcryptPasswordHasher } from '@/server/infrastructure/security/bcrypt-password-hasher';

import { TestDatabase } from '../support/test-database';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PASSWORD = 'una frase larga de prueba';
const NEW_PASSWORD = 'otra frase larga distinta';
const OPERATOR = 'operador@example.com';

describe('Access to the panel', () => {
  let database: TestDatabase;
  let accounts: PgAccountRepository;
  let signIn: SignInUseCase;
  let requestLink: RequestPasswordLinkUseCase;
  let setPassword: SetPasswordUseCase;
  let now: Date;
  const links: { to: string; url: string }[] = [];

  function advance(milliseconds: number): void {
    now = new Date(now.getTime() + milliseconds);
  }

  async function openSession(email = OPERATOR): Promise<string> {
    const session = await signIn.execute(email, PASSWORD);
    const tokenHash = hashAccessToken(session?.token);
    if (tokenHash === null) {
      throw new Error('The session did not open');
    }
    return tokenHash;
  }

  async function requestToken(email = OPERATOR): Promise<string> {
    await requestLink.execute(email);
    const url = links.at(-1)?.url ?? '';
    return new URLSearchParams(new URL(url).hash.slice(1)).get('codigo') ?? '';
  }

  beforeAll(async () => {
    database = await TestDatabase.create('access');
    accounts = new PgAccountRepository(database.pool);
    const hasher = new BcryptPasswordHasher();
    const clock = { now: () => now };
    const mailer = {
      sendPasswordLink: async (message: { to: string; url: string }) => {
        links.push(message);
      },
    };
    signIn = new SignInUseCase(accounts, hasher, clock);
    requestLink = new RequestPasswordLinkUseCase(accounts, mailer, clock, 'https://panel.test');
    setPassword = new SetPasswordUseCase(accounts, hasher, clock);
  });

  afterAll(async () => database.close());

  beforeEach(async () => {
    now = new Date();
    links.length = 0;
    await database.pool.query('TRUNCATE users, user_sessions, user_access_tokens CASCADE');
    await database.createUser({ email: OPERATOR, password: PASSWORD });
  });

  describe('sign in', () => {
    it('opens a session with the right password, whatever the case of the email', async () => {
      const session = await signIn.execute('Operador@Example.com', PASSWORD);

      const staff = await accounts.findSessionStaff(hashAccessToken(session?.token) ?? '', now);
      expect(staff).toMatchObject({ email: OPERATOR, role: 'STA_OPERATOR' });
      expect(session?.expiresAt.getTime()).toBe(now.getTime() + 8 * HOUR);
    });

    it('stores the hash of the token, never the token', async () => {
      const session = await signIn.execute(OPERATOR, PASSWORD);

      expect(await database.count('user_sessions', 'token_hash = $1', [session?.token])).toBe(0);
      expect(await database.count('user_sessions')).toBe(1);
    });

    it.each([
      ['a wrong password', OPERATOR, 'equivocada'],
      ['an unknown email', 'nadie@example.com', PASSWORD],
    ])('rejects %s', async (_case, email, password) => {
      expect(await signIn.execute(email, password)).toBeNull();
      expect(await database.count('user_sessions')).toBe(0);
    });

    it.each(['MERCHANT_ADMIN', 'MERCHANT_VIEWER'] as const)(
      'rejects a %s account with the right password',
      async (role) => {
        await database.createUser({ email: 'tienda@example.com', password: PASSWORD, role });

        expect(await signIn.execute('tienda@example.com', PASSWORD)).toBeNull();
      },
    );

    it('rejects an inactive account', async () => {
      await database.createUser({
        email: 'inactiva@example.com',
        password: PASSWORD,
        isActive: false,
      });

      expect(await signIn.execute('inactiva@example.com', PASSWORD)).toBeNull();
    });

    it('rejects an invited account that has no password yet', async () => {
      await database.pool.query("UPDATE users SET password_hash = '!'");

      expect(await signIn.execute(OPERATOR, '!')).toBeNull();
    });

    it('locks the account for 15 minutes after 5 wrong passwords in a row', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await signIn.execute(OPERATOR, 'equivocada');
      }
      expect(await signIn.execute(OPERATOR, PASSWORD)).toBeNull();

      advance(15 * MINUTE + 1);
      expect(await signIn.execute(OPERATOR, PASSWORD)).not.toBeNull();
    });

    it('starts a new count once the lock ends', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await signIn.execute(OPERATOR, 'equivocada');
      }
      advance(15 * MINUTE + 1);
      await signIn.execute(OPERATOR, 'equivocada');

      expect(await signIn.execute(OPERATOR, PASSWORD)).not.toBeNull();
    });

    it('clears the count when the person gets in', async () => {
      for (let round = 0; round < 2; round += 1) {
        for (let attempt = 0; attempt < 4; attempt += 1) {
          await signIn.execute(OPERATOR, 'equivocada');
        }
        expect(await signIn.execute(OPERATOR, PASSWORD)).not.toBeNull();
      }
    });

    it('checks at most 5 passwords when 30 attempts arrive at once', async () => {
      const candidates = await Promise.all(
        Array.from({ length: 30 }, () => accounts.registerLoginAttempt(OPERATOR, now)),
      );

      expect(candidates.filter((candidate) => candidate !== null)).toHaveLength(5);
    });
  });

  describe('session', () => {
    it('ends after 30 minutes without use', async () => {
      const tokenHash = await openSession();

      advance(30 * MINUTE - 1);
      expect(await accounts.findSessionStaff(tokenHash, now)).not.toBeNull();
      advance(1);
      expect(await accounts.findSessionStaff(tokenHash, now)).toBeNull();
    });

    it('stays open while it is used, but never beyond 8 hours', async () => {
      const tokenHash = await openSession();

      for (let elapsed = 0; elapsed < 8 * HOUR - 20 * MINUTE; elapsed += 20 * MINUTE) {
        advance(20 * MINUTE);
        await accounts.touchSession(tokenHash, now);
        expect(await accounts.findSessionStaff(tokenHash, now)).not.toBeNull();
      }
      advance(20 * MINUTE);
      await accounts.touchSession(tokenHash, now);
      expect(await accounts.findSessionStaff(tokenHash, now)).toBeNull();
    });

    it('does not come back to life with a late use', async () => {
      const tokenHash = await openSession();
      advance(31 * MINUTE);
      await accounts.touchSession(tokenHash, now);

      expect(await accounts.findSessionStaff(tokenHash, now)).toBeNull();
    });

    it.each([
      ['is deactivated', 'UPDATE users SET is_active = false'],
      ['becomes a merchant account', "UPDATE users SET role = 'MERCHANT_ADMIN'"],
    ])('stops working as soon as the account %s', async (_case, change) => {
      const tokenHash = await openSession();
      await database.pool.query(change);

      expect(await accounts.findSessionStaff(tokenHash, now)).toBeNull();
    });

    it('stops working after signing out', async () => {
      const tokenHash = await openSession();
      await accounts.closeSession(tokenHash);

      expect(await accounts.findSessionStaff(tokenHash, now)).toBeNull();
    });

    it('is deleted from the database once it expires and somebody signs in', async () => {
      await openSession();
      advance(9 * HOUR);
      await openSession();

      expect(await database.count('user_sessions')).toBe(1);
    });
  });

  describe('password link', () => {
    it('changes the password, closes the open sessions and leaves a record', async () => {
      const tokenHash = await openSession();
      const token = await requestToken();

      expect(await setPassword.execute(token, NEW_PASSWORD)).toEqual({ kind: 'SAVED' });
      expect(await accounts.findSessionStaff(tokenHash, now)).toBeNull();
      expect(await signIn.execute(OPERATOR, PASSWORD)).toBeNull();
      expect(await signIn.execute(OPERATOR, NEW_PASSWORD)).not.toBeNull();
      expect(await database.count('admin_audit_log', "action = 'user.password_set'")).toBe(1);
    });

    it('carries the code after # and is stored as a hash', async () => {
      const token = await requestToken();

      expect(links).toEqual([
        { to: OPERATOR, url: `https://panel.test/crear-contrasena#codigo=${token}` },
      ]);
      expect(await database.count('user_access_tokens', 'token_hash = $1', [token])).toBe(0);
    });

    it('works once, even with two attempts at the same time', async () => {
      const token = await requestToken();

      const results = await Promise.all([
        setPassword.execute(token, NEW_PASSWORD),
        setPassword.execute(token, `${NEW_PASSWORD} dos`),
      ]);
      expect(results.map(({ kind }) => kind).sort()).toEqual(['LINK_INVALID', 'SAVED']);
    });

    it('expires after 24 hours', async () => {
      const token = await requestToken();
      advance(24 * HOUR);

      expect(await setPassword.execute(token, NEW_PASSWORD)).toEqual({ kind: 'LINK_INVALID' });
    });

    it('stops working when a newer one is requested', async () => {
      const first = await requestToken();
      const second = await requestToken();

      expect(await setPassword.execute(first, NEW_PASSWORD)).toEqual({ kind: 'LINK_INVALID' });
      expect(await setPassword.execute(second, NEW_PASSWORD)).toEqual({ kind: 'SAVED' });
    });

    it('survives a weak password, so the person can try another', async () => {
      const token = await requestToken();

      expect(await setPassword.execute(token, 'corta')).toMatchObject({ kind: 'WEAK_PASSWORD' });
      expect(await setPassword.execute(token, NEW_PASSWORD)).toEqual({ kind: 'SAVED' });
    });

    it('is sent at most 3 times per hour', async () => {
      await Promise.all(Array.from({ length: 6 }, () => requestLink.execute(OPERATOR)));
      expect(links).toHaveLength(3);

      advance(HOUR + 1);
      await requestLink.execute(OPERATOR);
      expect(links).toHaveLength(4);
    });

    it('unlocks an account locked by wrong passwords', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await signIn.execute(OPERATOR, 'equivocada');
      }
      await setPassword.execute(await requestToken(), NEW_PASSWORD);

      expect(await signIn.execute(OPERATOR, NEW_PASSWORD)).not.toBeNull();
    });

    it('is not sent to unknown, inactive or merchant accounts', async () => {
      await database.createUser({ email: 'i@example.com', password: PASSWORD, isActive: false });
      await database.createUser({
        email: 't@example.com',
        password: PASSWORD,
        role: 'MERCHANT_ADMIN',
      });
      for (const email of ['nadie@example.com', 'i@example.com', 't@example.com']) {
        await requestLink.execute(email);
      }

      expect(links).toHaveLength(0);
    });

    it('rejects an invented code', async () => {
      const invented = createAccessToken().token;

      expect(await setPassword.execute(invented, NEW_PASSWORD)).toEqual({ kind: 'LINK_INVALID' });
      expect(await setPassword.execute('no-es-un-codigo', NEW_PASSWORD)).toEqual({
        kind: 'LINK_INVALID',
      });
    });
  });
});
