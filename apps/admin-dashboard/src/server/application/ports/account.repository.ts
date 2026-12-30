import type { Staff } from '../../domain/permissions';

export interface LoginCandidate {
  readonly userId: string;
  readonly email: string;
  readonly role: string;
  readonly isActive: boolean;
  readonly passwordHash: string;
}

export interface NewSession {
  readonly tokenHash: string;
  readonly userId: string;
  readonly now: Date;
  readonly expiresAt: Date;
}

export interface NewPasswordLink {
  readonly tokenHash: string;
  readonly userId: string;
  readonly now: Date;
  readonly expiresAt: Date;
}

export interface AccountRepository {
  /**
   * Counts the attempt before the password is checked, so simultaneous attempts cannot
   * exceed the limit. Null when the account does not exist or is locked.
   */
  registerLoginAttempt(email: string, now: Date): Promise<LoginCandidate | null>;
  /** Also clears the failed attempts and deletes the expired sessions. */
  openSession(session: NewSession): Promise<void>;
  /** Null unless the session is in date and the account is still an active STA one. */
  findSessionStaff(tokenHash: string, now: Date): Promise<Staff | null>;
  touchSession(tokenHash: string, now: Date): Promise<void>;
  closeSession(tokenHash: string): Promise<void>;
  findActiveStaff(email: string): Promise<Staff | null>;
  /** Cancels the previous links. False when the account reached the hourly limit. */
  savePasswordLink(link: NewPasswordLink): Promise<boolean>;
  findPasswordLinkStaff(tokenHash: string, now: Date): Promise<Staff | null>;
  /** Uses the link up and closes every session of the account. False if it was no longer valid. */
  redeemPasswordLink(tokenHash: string, passwordHash: string, now: Date): Promise<boolean>;
}
