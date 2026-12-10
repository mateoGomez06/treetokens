import 'dotenv/config';

import type { EventPublisher } from '../application/ports/event-publisher';
import type { SecretDecryptor } from '../application/ports/secret-decryptor';
import { AuthenticateMerchantUseCase } from '../application/use-cases/authenticate-merchant.use-case';
import { GetCompensationStatusUseCase } from '../application/use-cases/get-compensation-status.use-case';
import { IngestCompensationUseCase } from '../application/use-cases/ingest-compensation.use-case';
import { type AppEnv, loadEnv } from './config/env';
import { buildServer } from './http/server';
import { LocalEventPublisher } from './messaging/local-event-publisher';
import { PubSubEventPublisher } from './messaging/pubsub-event-publisher';
import { PgCompensationRepository } from './postgres/pg-compensation.repository';
import { PgMerchantAuthRepository } from './postgres/pg-merchant-auth.repository';
import { checkDatabaseHealth, createPostgresPool } from './postgres/pool';
import { KmsSecretDecryptor } from './security/kms-secret-decryptor';
import { LocalSecretDecryptor } from './security/local-secret-decryptor';

function createSecretDecryptor(env: AppEnv): SecretDecryptor {
  if (env.SECRET_DECRYPTOR_PROVIDER === 'kms') {
    return new KmsSecretDecryptor({
      keyName: env.GCP_KMS_KEY_NAME ?? '',
    });
  }

  return new LocalSecretDecryptor({
    nodeEnv: env.NODE_ENV,
    localEncryptionKeyHex: env.LOCAL_ENCRYPTION_KEY,
  });
}

function createEventPublisher(env: AppEnv): EventPublisher {
  if (env.EVENT_PUBLISHER_PROVIDER === 'pubsub') {
    return new PubSubEventPublisher({
      topicName: env.GCP_PUBSUB_TOPIC ?? '',
    });
  }

  return new LocalEventPublisher();
}

async function bootstrap(): Promise<void> {
  const env = loadEnv(process.env);
  const pool = createPostgresPool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
  });

  const merchantAuthRepo = new PgMerchantAuthRepository(pool);
  const compensationRepo = new PgCompensationRepository(pool);
  const secretDecryptor = createSecretDecryptor(env);
  const eventPublisher = createEventPublisher(env);

  const authenticateMerchant = new AuthenticateMerchantUseCase({
    merchantAuthRepo,
    secretDecryptor,
  });
  const ingestCompensation = new IngestCompensationUseCase({
    compensationRepo,
    eventPublisher,
  });
  const getCompensationStatus = new GetCompensationStatusUseCase(compensationRepo);

  const server = buildServer({
    logLevel: env.LOG_LEVEL,
    checkDatabase: () => checkDatabaseHealth(pool),
    authenticateMerchant,
    ingestCompensation,
    getCompensationStatus,
  });

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    server.log.info({ signal }, 'Graceful shutdown initiated');
    try {
      await server.close();
      await pool.end();
      process.exit(0);
    } catch (error: unknown) {
      server.log.error({ err: error }, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await server.listen({
    port: env.PORT,
    host: env.HOST,
  });
}

void bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Fatal startup error: ${message}\n`);
  process.exit(1);
});
