import { compare, hash } from 'bcryptjs';

import type { PasswordHasher } from '../../application/ports/password-hasher';

const COST = 12;
const BCRYPT_HASH_LENGTH = 60;

/** Hash of a random text nobody knows. It only makes the comparison take the usual time. */
const UNKNOWN_PASSWORD_HASH = '$2b$12$m5gJqDHmv7eZeyhO2CVpAeNG.wZTVjDY2HM4p62x7.3n.Mj9w1VMe';

export class BcryptPasswordHasher implements PasswordHasher {
  public async hash(password: string): Promise<string> {
    return hash(password, COST);
  }

  public async verify(password: string, storedHash: string | null): Promise<boolean> {
    // Invited accounts hold a placeholder until they choose a password.
    const isUsable = storedHash !== null && storedHash.length === BCRYPT_HASH_LENGTH;
    const matches = await compare(password, isUsable ? storedHash : UNKNOWN_PASSWORD_HASH);
    return isUsable && matches;
  }
}
