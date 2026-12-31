/** The Ingestion API reads the result with its own `SecretDecryptor`. The panel cannot. */
export interface SecretEncryptor {
  encrypt(secret: string): Promise<string>;
}
