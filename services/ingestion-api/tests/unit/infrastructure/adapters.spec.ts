import { loadEnv } from '../../../src/infrastructure/config/env';
import { LocalEventPublisher } from '../../../src/infrastructure/messaging/local-event-publisher';
import { PubSubEventPublisher } from '../../../src/infrastructure/messaging/pubsub-event-publisher';
import { KmsSecretDecryptor } from '../../../src/infrastructure/security/kms-secret-decryptor';

describe('Infrastructure Config & Cloud Adapter Contracts', () => {
  it('loadEnv loads safe defaults for development and fails fast on invalid production or port config', () => {
    const defaultEnv = loadEnv();
    expect(defaultEnv.PORT).toBeGreaterThan(0);

    const devEnv = loadEnv({ NODE_ENV: 'development' });
    expect(devEnv.PORT).toBe(8080);
    expect(devEnv.SECRET_DECRYPTOR_PROVIDER).toBe('local');
    expect(devEnv.EVENT_PUBLISHER_PROVIDER).toBe('local');

    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        PORT: 'not-a-port',
      }),
    ).toThrow(/Invalid environment configuration/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        SECRET_DECRYPTOR_PROVIDER: 'local',
      }),
    ).toThrow(/prohibited when NODE_ENV=production/i);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        SECRET_DECRYPTOR_PROVIDER: 'kms',
      }),
    ).toThrow(/GCP_KMS_KEY_NAME is required/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        EVENT_PUBLISHER_PROVIDER: 'pubsub',
      }),
    ).toThrow(/GCP_PUBSUB_TOPIC is required/);

    const prodEnv = loadEnv({
      NODE_ENV: 'production',
      SECRET_DECRYPTOR_PROVIDER: 'kms',
      GCP_KMS_KEY_NAME: 'projects/p/locations/l/keyRings/r/cryptoKeys/k',
      EVENT_PUBLISHER_PROVIDER: 'pubsub',
      GCP_PUBSUB_TOPIC: 'projects/p/topics/t',
    });
    expect(prodEnv.SECRET_DECRYPTOR_PROVIDER).toBe('kms');
    expect(prodEnv.EVENT_PUBLISHER_PROVIDER).toBe('pubsub');
  });

  it('KmsSecretDecryptor delegates decryption (Buffer, string, raw base64) and guards empty keyName/client/plaintext', async () => {
    expect(() => new KmsSecretDecryptor({ keyName: '   ' })).toThrow(/non-empty/);

    const unconfigured = new KmsSecretDecryptor({ keyName: 'projects/p/keys/k' });
    await expect(unconfigured.decrypt('abc')).rejects.toThrow(/@google-cloud\/kms/);

    const mockClient = {
      decrypt: jest
        .fn()
        .mockResolvedValueOnce([{ plaintext: Buffer.from('decrypted-hmac-secret') }])
        .mockResolvedValueOnce([{ plaintext: 'string-secret' }])
        .mockResolvedValueOnce([{ plaintext: null }]),
    };
    const kms = new KmsSecretDecryptor({
      keyName: 'projects/p/keys/k',
      client: mockClient,
    });
    await expect(
      kms.decrypt(`kms:v1:${Buffer.from('cipher').toString('base64')}`),
    ).resolves.toBe('decrypted-hmac-secret');
    await expect(kms.decrypt(Buffer.from('raw-cipher').toString('base64'))).resolves.toBe(
      'string-secret',
    );
    await expect(kms.decrypt('YWJj')).rejects.toThrow(/empty plaintext/i);
  });

  it('LocalEventPublisher & PubSubEventPublisher publish compensation events and guard unconfigured PubSub', async () => {
    const logger = { info: jest.fn() };
    const localPub = new LocalEventPublisher(logger, 2);
    const event = {
      compensation_id: 'c-1',
      merchant_id: 'm-1',
      is_test: false,
      external_order_id: 'ORD-1',
    };

    await localPub.publishCompensationRequested(event);
    await localPub.publishCompensationRequested({ ...event, compensation_id: 'c-2' });
    await localPub.publishCompensationRequested({ ...event, compensation_id: 'c-3' });

    expect(localPub.getPublishedEvents()).toHaveLength(2);
    expect(logger.info).toHaveBeenCalledTimes(3);
    localPub.clear();
    expect(localPub.getPublishedEvents()).toHaveLength(0);

    expect(() => new PubSubEventPublisher({ topicName: '   ' })).toThrow(/non-empty/);
    const unconfiguredPubSub = new PubSubEventPublisher({ topicName: 'projects/p/topics/t' });
    await expect(unconfiguredPubSub.publishCompensationRequested(event)).rejects.toThrow(
      /@google-cloud\/pubsub/,
    );

    const publishMessage = jest.fn().mockResolvedValue('msg-id-1');
    const pubsub = new PubSubEventPublisher({
      topicName: 'projects/p/topics/compensations',
      topicClient: { publishMessage },
    });
    await pubsub.publishCompensationRequested(event);
    expect(publishMessage).toHaveBeenCalledTimes(1);
  });
});
