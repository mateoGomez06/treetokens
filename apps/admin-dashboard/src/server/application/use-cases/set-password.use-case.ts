import { findPasswordProblem } from '../../domain/access-policy';
import { hashAccessToken } from '../access-token';
import type { AccountRepository } from '../ports/account.repository';
import type { Clock } from '../ports/clock';
import type { PasswordHasher } from '../ports/password-hasher';

export type SetPasswordResult =
  | { readonly kind: 'SAVED' }
  | { readonly kind: 'LINK_INVALID' }
  | { readonly kind: 'WEAK_PASSWORD'; readonly reason: string };

export class SetPasswordUseCase {
  public constructor(
    private readonly accounts: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
  ) {}

  public async execute(token: string, password: string): Promise<SetPasswordResult> {
    const tokenHash = hashAccessToken(token);
    const staff =
      tokenHash === null
        ? null
        : await this.accounts.findPasswordLinkStaff(tokenHash, this.clock.now());
    if (tokenHash === null || staff === null) {
      return { kind: 'LINK_INVALID' };
    }

    const reason = findPasswordProblem(password, staff.email);
    if (reason !== null) {
      return { kind: 'WEAK_PASSWORD', reason };
    }

    const passwordHash = await this.hasher.hash(password);
    const redeemed = await this.accounts.redeemPasswordLink(
      tokenHash,
      passwordHash,
      this.clock.now(),
    );
    return { kind: redeemed ? 'SAVED' : 'LINK_INVALID' };
  }
}
