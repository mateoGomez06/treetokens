import { randomBytes } from 'node:crypto';

import { LocalSecretDecryptor } from '../../../src/infrastructure/security/local-secret-decryptor';

describe('LocalSecretDecryptor', () => {
  const TEST_KEY_HEX = randomBytes(32).toString('hex');

  it('refuses instantiation when NODE_ENV === production', () => {
    expect(
      () =>
        new LocalSecretDecryptor({
          nodeEnv: 'production',
          localEncryptionKeyHex: TEST_KEY_HEX,
        }),
    ).toThrow(/cannot be instantiated in production/i);
  });

  it('decrypts canonical database/seed.sql vault:v1:aes256gcm:<base64> format in non-production', async () => {
    const decryptor = new LocalSecretDecryptor({
      nodeEnv: 'development',
      localEncryptionKeyHex: '   ',
    });

    const liveSeedCiphertext =
      'vault:v1:aes256gcm:dGVzdF9zZWNyZXRfa2V5X2Zvcl90aWVuZGFfZGVtb19zdGFfdHJlZXRva2Vucw==';
    const sandboxSeedCiphertext =
      'vault:v1:aes256gcm:dGVzdF9zYW5kYm94X3NlY3JldF9mb3JfdGllbmRhX2RlbW9fc3RhX3RyZWV0b2tlbnM=';

    await expect(decryptor.decrypt(liveSeedCiphertext)).resolves.toBe(
      'test_secret_key_for_tienda_demo_sta_treetokens',
    );
    await expect(decryptor.decrypt(sandboxSeedCiphertext)).resolves.toBe(
      'test_sandbox_secret_for_tienda_demo_sta_treetokens',
    );
    await expect(decryptor.decrypt('vault:v1:aes256gcm:   ')).rejects.toThrow(/Empty seed/);
    await expect(decryptor.decrypt('vault:v1:aes256gcm:====')).rejects.toThrow(/empty/i);
  });

  it('encrypts and decrypts real local AES-256-GCM secrets cleanly', async () => {
    const decryptor = new LocalSecretDecryptor({
      nodeEnv: 'test',
      localEncryptionKeyHex: TEST_KEY_HEX,
    });

    const plaintext = 'super-secret-merchant-hmac-key-2026';
    const encrypted = decryptor.encryptLocal(plaintext);

    expect(encrypted.startsWith('local:v1:aes256gcm:')).toBe(true);
    await expect(decryptor.decrypt(encrypted)).resolves.toBe(plaintext);
  });

  it('rejects missing key, bad IV/tag lengths, tampered ciphertext, invalid keys, and unsupported formats', async () => {
    expect(
      () =>
        new LocalSecretDecryptor({
          nodeEnv: 'test',
          localEncryptionKeyHex: 'short-key',
        }),
    ).toThrow(/64-character hex string/);

    const noKeyDecryptor = new LocalSecretDecryptor({ nodeEnv: 'test' });
    expect(() => noKeyDecryptor.encryptLocal('abc')).toThrow(/LOCAL_ENCRYPTION_KEY is required/);
    await expect(noKeyDecryptor.decrypt('local:v1:aes256gcm:a:b:c')).rejects.toThrow(
      /LOCAL_ENCRYPTION_KEY is required/,
    );

    const decryptor = new LocalSecretDecryptor({
      nodeEnv: 'test',
      localEncryptionKeyHex: TEST_KEY_HEX,
    });

    const encrypted = decryptor.encryptLocal('secret-value');
    const tampered = `${encrypted.slice(0, -2)}AA`;

    await expect(decryptor.decrypt(tampered)).rejects.toThrow();
    await expect(decryptor.decrypt('plaintext-not-allowed')).rejects.toThrow(/Unsupported/);
    await expect(decryptor.decrypt('local:v1:aes256gcm:only-two:parts')).rejects.toThrow(
      /Malformed/,
    );
    await expect(
      decryptor.decrypt(
        `local:v1:aes256gcm:${Buffer.from('short').toString('base64')}:${Buffer.from('short').toString('base64')}:AAAA`,
      ),
    ).rejects.toThrow(/Invalid AES-256-GCM IV/);
  });
});
