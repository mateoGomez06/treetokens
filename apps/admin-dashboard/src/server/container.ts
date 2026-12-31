import 'server-only';

import type { Pool } from 'pg';

import type { AccountRepository } from './application/ports/account.repository';
import type { FailureRepository } from './application/ports/failure.repository';
import type { LedgerRepository } from './application/ports/ledger.repository';
import type { MerchantRepository } from './application/ports/merchant.repository';
import type { OrderReader } from './application/ports/order.reader';
import type { SecretEncryptor } from './application/ports/secret-encryptor';
import { CreateMerchantUseCase } from './application/use-cases/create-merchant.use-case';
import { RenewApiKeyUseCase } from './application/use-cases/renew-api-key.use-case';
import { ReprocessFailuresUseCase } from './application/use-cases/reprocess-failures.use-case';
import { RequestPasswordLinkUseCase } from './application/use-cases/request-password-link.use-case';
import { SetPasswordUseCase } from './application/use-cases/set-password.use-case';
import { SignInUseCase } from './application/use-cases/sign-in.use-case';
import { loadEnv, type PanelEnv } from './infrastructure/config/env';
import { BrevoAccountMailer, ConsoleAccountMailer } from './infrastructure/email/account-mailers';
import { createDatabasePool } from './infrastructure/postgres/database';
import { PgAccountRepository } from './infrastructure/postgres/pg-account.repository';
import { PgFailureRepository } from './infrastructure/postgres/pg-failure.repository';
import { PgLedgerRepository } from './infrastructure/postgres/pg-ledger.repository';
import { PgMerchantRepository } from './infrastructure/postgres/pg-merchant.repository';
import { PgOrderReader } from './infrastructure/postgres/pg-order.reader';
import { BcryptPasswordHasher } from './infrastructure/security/bcrypt-password-hasher';
import { KmsSecretEncryptor, LocalSecretEncryptor } from './infrastructure/security/secret-encryptors';
import { HttpWorkerClient } from './infrastructure/worker/http-worker-client';

export interface Container {
  readonly env: PanelEnv;
  readonly pool: Pool;
  readonly accounts: AccountRepository;
  readonly orders: OrderReader;
  readonly failures: FailureRepository;
  readonly ledger: LedgerRepository;
  readonly merchants: MerchantRepository;
  readonly createMerchant: CreateMerchantUseCase;
  readonly renewApiKey: RenewApiKeyUseCase;
  readonly reprocessFailures: ReprocessFailuresUseCase;
  readonly signIn: SignInUseCase;
  readonly requestPasswordLink: RequestPasswordLinkUseCase;
  readonly setPassword: SetPasswordUseCase;
}

function createMailer(env: PanelEnv): BrevoAccountMailer | ConsoleAccountMailer {
  const { BREVO_API_KEY: apiKey, EMAIL_SENDER_ADDRESS: email, EMAIL_SENDER_NAME: name } = env;
  return env.EMAIL_PROVIDER === 'brevo' && apiKey !== undefined && email !== undefined
    ? new BrevoAccountMailer({ apiKey, sender: { name, email } })
    : new ConsoleAccountMailer();
}

/** The settings already demand the value that each one needs. */
function createSecretEncryptor(env: PanelEnv): SecretEncryptor {
  return env.SECRETS_PROVIDER === 'kms'
    ? new KmsSecretEncryptor({ keyName: env.GCP_KMS_KEY_NAME ?? '' })
    : new LocalSecretEncryptor(env.LOCAL_ENCRYPTION_KEY ?? '');
}

function createContainer(): Container {
  const env = loadEnv(process.env);
  const pool = createDatabasePool(env.DATABASE_URL, env.DB_POOL_MAX);
  const accounts = new PgAccountRepository(pool);
  const hasher = new BcryptPasswordHasher();
  const clock = { now: () => new Date() };
  const failures = new PgFailureRepository(pool);
  const merchants = new PgMerchantRepository(pool);
  const encryptor = createSecretEncryptor(env);
  const worker = new HttpWorkerClient({ baseUrl: env.WORKER_BASE_URL, auth: env.WORKER_AUTH });

  return {
    env,
    pool,
    accounts,
    orders: new PgOrderReader(pool),
    failures,
    ledger: new PgLedgerRepository(pool),
    merchants,
    createMerchant: new CreateMerchantUseCase(merchants, encryptor),
    renewApiKey: new RenewApiKeyUseCase(merchants, encryptor),
    reprocessFailures: new ReprocessFailuresUseCase(failures, worker),
    signIn: new SignInUseCase(accounts, hasher, clock),
    requestPasswordLink: new RequestPasswordLinkUseCase(
      accounts,
      createMailer(env),
      clock,
      env.PANEL_BASE_URL,
    ),
    setPassword: new SetPasswordUseCase(accounts, hasher, clock),
  };
}

/** Next.js loads this module more than once; a single pool must serve all the copies. */
const shared = globalThis as typeof globalThis & { treetokensPanel?: Container };

export function getContainer(): Container {
  shared.treetokensPanel ??= createContainer();
  return shared.treetokensPanel;
}
