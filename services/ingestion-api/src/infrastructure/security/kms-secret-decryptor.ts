import type { SecretDecryptor } from '../../application/ports/secret-decryptor';

export interface KmsDecryptClient {
  decrypt(request: {
    readonly name: string;
    readonly ciphertext: Uint8Array;
  }): Promise<readonly [{ readonly plaintext?: Uint8Array | string | null }]>;
}

export interface KmsSecretDecryptorOptions {
  readonly keyName: string;
  readonly client?: KmsDecryptClient | undefined;
}

const KMS_CIPHERTEXT_PREFIX = 'kms:v1:';

/**
 * Production-ready Google Cloud KMS SecretDecryptor adapter contract.
 * Inject a `@google-cloud/kms` KeyManagementServiceClient via `options.client`
 * when deploying to Google Cloud Run.
 */
export class KmsSecretDecryptor implements SecretDecryptor {
  private readonly keyName: string;
  private readonly client: KmsDecryptClient | undefined;

  public constructor(options: KmsSecretDecryptorOptions) {
    if (options.keyName.trim().length === 0) {
      throw new Error('KmsSecretDecryptor requires a non-empty GCP KMS keyName.');
    }
    this.keyName = options.keyName;
    this.client = options.client;
  }

  public async decrypt(encryptedSecret: string): Promise<string> {
    if (this.client === undefined) {
      throw new Error(
        'KmsSecretDecryptor requires an initialized @google-cloud/kms client in Cloud Run production.',
      );
    }

    const normalizedBase64 = encryptedSecret.startsWith(KMS_CIPHERTEXT_PREFIX)
      ? encryptedSecret.slice(KMS_CIPHERTEXT_PREFIX.length)
      : encryptedSecret;

    const ciphertext = Buffer.from(normalizedBase64, 'base64');
    const [response] = await this.client.decrypt({
      name: this.keyName,
      ciphertext,
    });

    const plaintext = response.plaintext;
    if (plaintext === undefined || plaintext === null) {
      throw new Error('Google Cloud KMS returned an empty plaintext payload.');
    }

    return typeof plaintext === 'string'
      ? plaintext
      : Buffer.from(plaintext).toString('utf8');
  }
}
