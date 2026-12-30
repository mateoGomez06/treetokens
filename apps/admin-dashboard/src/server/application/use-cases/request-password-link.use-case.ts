import { PASSWORD_LINK_TTL_MS } from '../../domain/access-policy';
import { createAccessToken } from '../access-token';
import type { AccountMailer } from '../ports/account-mailer';
import type { AccountRepository } from '../ports/account.repository';
import type { Clock } from '../ports/clock';

export class RequestPasswordLinkUseCase {
  public constructor(
    private readonly accounts: AccountRepository,
    private readonly mailer: AccountMailer,
    private readonly clock: Clock,
    private readonly panelBaseUrl: string,
  ) {}

  /** Works on locked accounts too: nobody can shut a person out by failing their password. */
  public async execute(email: string): Promise<void> {
    const staff = await this.accounts.findActiveStaff(email);
    if (staff === null) {
      return;
    }
    const now = this.clock.now();
    const { token, tokenHash } = createAccessToken();
    const saved = await this.accounts.savePasswordLink({
      tokenHash,
      userId: staff.userId,
      now,
      expiresAt: new Date(now.getTime() + PASSWORD_LINK_TTL_MS),
    });
    if (saved) {
      // After `#` the browser never sends the code to the server, so it stays out of the logs.
      const url = new URL(`/crear-contrasena#codigo=${token}`, this.panelBaseUrl).href;
      await this.mailer.sendPasswordLink({ to: staff.email, url });
    }
  }
}
