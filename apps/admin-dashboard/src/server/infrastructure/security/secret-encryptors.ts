import { createCipheriv, randomBytes } from 'node:crypto';

import { z } from 'zod';

import type { SecretEncryptor } from '../../application/ports/secret-encryptor';

const IV_BYTES = 12;
const TIMEOUT_MS = 10_000;

/** Only exists inside Google Cloud: it gives the permission of the panel's own account. */
const TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
const KMS_URL = 'https://cloudkms.googleapis.com/v1';

const TokenSchema = z.object({ access_token: z.string().min(1) });
const EncryptedSchema = z.object({ ciphertext: z.base64().min(1) });

/** For work on this computer. The Ingestion API must have the same key to read the result. */
export class LocalSecretEncryptor implements SecretEncryptor {
  private readonly key: Buffer;

  public constructor(keyHex: string) {
    this.key = Buffer.from(keyHex, 'hex');
  }

  public async encrypt(secret: string): Promise<string> {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    const parts = [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64'));
    return `local:v1:aes256gcm:${parts.join(':')}`;
  }
}

export interface KmsSecretEncryptorOptions {
  readonly keyName: string;
  readonly fetchFn?: typeof fetch;
}

export class KmsSecretEncryptor implements SecretEncryptor {
  private readonly fetchFn: typeof fetch;

  public constructor(private readonly options: KmsSecretEncryptorOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
  }

  public async encrypt(secret: string): Promise<string> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const identity = await this.fetchFn(TOKEN_URL, {
      headers: { 'Metadata-Flavor': 'Google' },
      cache: 'no-store',
      signal,
    });
    if (!identity.ok) {
      throw new Error(`Google no entregó el permiso para cifrar (${identity.status})`);
    }
    const { access_token: token } = TokenSchema.parse(await identity.json());

    const response = await this.fetchFn(`${KMS_URL}/${this.options.keyName}:encrypt`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plaintext: Buffer.from(secret, 'utf8').toString('base64') }),
      redirect: 'error',
      cache: 'no-store',
      signal,
    });
    if (!response.ok) {
      throw new Error(`KMS respondió ${response.status} al cifrar una llave`);
    }
    return `kms:v1:${EncryptedSchema.parse(await response.json()).ciphertext}`;
  }
}
