export interface SecretDecryptor {
  decrypt(encryptedSecret: string): Promise<string>;
}
