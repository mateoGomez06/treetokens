import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import type { SecretDecryptor } from '../../application/ports/secret-decryptor';

const LOCAL_AES_GCM_PREFIX = 'local:v1:aes256gcm:';
const SEED_VAULT_PREFIX = 'vault:v1:aes256gcm:';
const AES_256_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_AUTH_TAG_BYTES = 16;

export interface LocalSecretDecryptorOptions {
  readonly nodeEnv: string;
  readonly localEncryptionKeyHex?: string | undefined;
}

function parseKeyBuffer(keyHex: string | undefined): Buffer | null {
  if (keyHex === undefined || keyHex.trim().length === 0) {
    return null;
  }
  const trimmed = keyHex.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new Error('LOCAL_ENCRYPTION_KEY must be a 64-character hex string (32 bytes for AES-256-GCM).');
  }
  return Buffer.from(trimmed, 'hex');
}

/**
 * Local development & testing secret decryptor supporting:
 * 1) Real local AES-256-GCM payloads: `local:v1:aes256gcm:<iv_b64>:<authTag_b64>:<ciphertext_b64>`
 * 2) Canonical database/seed.sql local format: `vault:v1:aes256gcm:<base64>`
 *
 * Strictly prohibited when NODE_ENV === 'production' (Constitution Sec 3.3).
 */
export class LocalSecretDecryptor implements SecretDecryptor {
  private readonly nodeEnv: string;
  private readonly encryptionKey: Buffer | null;

  public constructor(options: LocalSecretDecryptorOptions) {
    if (options.nodeEnv === 'production') {
      throw new Error(
        'LocalSecretDecryptor cannot be instantiated in production. Use KmsSecretDecryptor.',
      );
    }
    this.nodeEnv = options.nodeEnv;
    this.encryptionKey = parseKeyBuffer(options.localEncryptionKeyHex);
  }

  public async decrypt(encryptedSecret: string): Promise<string> {
    if (this.nodeEnv === 'production') {
      throw new Error('LocalSecretDecryptor is disabled in production.');
    }

    if (encryptedSecret.startsWith(LOCAL_AES_GCM_PREFIX)) {
      return this.decryptLocalAesGcm(encryptedSecret.slice(LOCAL_AES_GCM_PREFIX.length));
    }

    if (encryptedSecret.startsWith(SEED_VAULT_PREFIX)) {
      return this.decryptSeedVaultFormat(encryptedSecret.slice(SEED_VAULT_PREFIX.length));
    }

    throw new Error('Unsupported encrypted secret format for LocalSecretDecryptor.');
  }

  public encryptLocal(plaintext: string): string {
    if (this.encryptionKey === null || this.encryptionKey.length !== AES_256_KEY_BYTES) {
      throw new Error('LOCAL_ENCRYPTION_KEY is required for local AES-256-GCM encryption.');
    }

    const iv = randomBytes(GCM_IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return `${LOCAL_AES_GCM_PREFIX}${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
  }

  private decryptLocalAesGcm(encodedPayload: string): string {
    if (this.encryptionKey === null || this.encryptionKey.length !== AES_256_KEY_BYTES) {
      throw new Error('LOCAL_ENCRYPTION_KEY is required to decrypt local AES-256-GCM secrets.');
    }

    const parts = encodedPayload.split(':');
    if (parts.length !== 3) {
      throw new Error('Malformed local AES-256-GCM secret payload.');
    }

    const [ivB64, authTagB64, ciphertextB64] = parts;
    if (ivB64 === undefined || authTagB64 === undefined || ciphertextB64 === undefined) {
      throw new Error('Malformed local AES-256-GCM secret segments.');
    }

    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const ciphertext = Buffer.from(ciphertextB64, 'base64');

    if (iv.length !== GCM_IV_BYTES || authTag.length !== GCM_AUTH_TAG_BYTES) {
      throw new Error('Invalid AES-256-GCM IV or authentication tag length.');
    }

    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  }

  private decryptSeedVaultFormat(base64Value: string): string {
    const trimmed = base64Value.trim();
    if (trimmed.length === 0) {
      throw new Error('Empty seed secret payload.');
    }
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
    if (decoded.length === 0) {
      throw new Error('Decoded seed secret is empty.');
    }
    return decoded;
  }
}
