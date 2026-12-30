export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /** Takes the same time when there is no stored hash, so the answer reveals nothing. */
  verify(password: string, storedHash: string | null): Promise<boolean>;
}
