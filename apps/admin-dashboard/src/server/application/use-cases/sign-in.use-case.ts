import { SESSION_MAX_MS } from '../../domain/access-policy';
import { isStaffRole } from '../../domain/permissions';
import { createAccessToken } from '../access-token';
import type { AccountRepository } from '../ports/account.repository';
import type { Clock } from '../ports/clock';
import type { PasswordHasher } from '../ports/password-hasher';

export interface OpenedSession {
  readonly token: string;
  readonly expiresAt: Date;
}

export class SignInUseCase {
  public constructor(
    private readonly accounts: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
  ) {}

  /** Null for any rejection: the caller must not know which part failed. */
  public async execute(email: string, password: string): Promise<OpenedSession | null> {
    const now = this.clock.now();
    const account = await this.accounts.registerLoginAttempt(email, now);
    const matches = await this.hasher.verify(password, account?.passwordHash ?? null);
    if (account === null || !matches || !account.isActive || !isStaffRole(account.role)) {
      return null;
    }

    const { token, tokenHash } = createAccessToken();
    const expiresAt = new Date(now.getTime() + SESSION_MAX_MS);
    await this.accounts.openSession({ tokenHash, userId: account.userId, now, expiresAt });
    return { token, expiresAt };
  }
}
