import type { Pool } from 'pg';

import type {
  AccountRepository,
  LoginCandidate,
  NewPasswordLink,
  NewSession,
} from '../../application/ports/account.repository';
import {
  LOCKOUT_MS,
  MAX_FAILED_LOGINS,
  MAX_PASSWORD_LINKS_PER_HOUR,
  PASSWORD_LINK_WINDOW_MS,
  SESSION_IDLE_MS,
} from '../../domain/access-policy';
import { type Staff, type StaffRole, STAFF_ROLES } from '../../domain/permissions';
import { runInTransaction } from './database';

/** Activity is saved at most this often. */
const TOUCH_INTERVAL_MS = 60_000;

interface CandidateRow {
  readonly id: string;
  readonly email: string;
  readonly role: string;
  readonly is_active: boolean;
  readonly password_hash: string;
}

interface StaffRow {
  readonly user_id: string;
  readonly email: string;
  readonly role: StaffRole;
}

function before(date: Date, milliseconds: number): Date {
  return new Date(date.getTime() - milliseconds);
}

function toStaff(row: StaffRow | undefined): Staff | null {
  return row === undefined ? null : { userId: row.user_id, email: row.email, role: row.role };
}

export class PgAccountRepository implements AccountRepository {
  public constructor(private readonly pool: Pool) {}

  public async registerLoginAttempt(email: string, now: Date): Promise<LoginCandidate | null> {
    // An expired lock starts a new count. The row lock makes simultaneous attempts wait their turn.
    const result = await this.pool.query<CandidateRow>(
      `
        UPDATE users
        SET failed_login_count = CASE WHEN locked_until IS NULL THEN failed_login_count + 1 ELSE 1 END,
            locked_until = CASE
              WHEN locked_until IS NULL AND failed_login_count + 1 >= $3 THEN $4::timestamptz
            END
        WHERE lower(email) = lower($1)
          AND (locked_until IS NULL OR locked_until <= $2)
        RETURNING id, email, role, is_active, password_hash
      `,
      [email, now, MAX_FAILED_LOGINS, new Date(now.getTime() + LOCKOUT_MS)],
    );
    const row = result.rows[0];
    return row === undefined
      ? null
      : {
          userId: row.id,
          email: row.email,
          role: row.role,
          isActive: row.is_active,
          passwordHash: row.password_hash,
        };
  }

  public async openSession({ tokenHash, userId, now, expiresAt }: NewSession): Promise<void> {
    await runInTransaction(this.pool, async (client) => {
      await client.query(
        'UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1',
        [userId],
      );
      await client.query('DELETE FROM user_sessions WHERE expires_at <= $1 OR last_seen_at <= $2', [
        now,
        before(now, SESSION_IDLE_MS),
      ]);
      await client.query(
        `INSERT INTO user_sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
         VALUES ($1, $2, $3, $3, $4)`,
        [tokenHash, userId, now, expiresAt],
      );
    });
  }

  public async findSessionStaff(tokenHash: string, now: Date): Promise<Staff | null> {
    const result = await this.pool.query<StaffRow>(
      `
        SELECT u.id AS user_id, u.email, u.role
        FROM user_sessions s
        INNER JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.expires_at > $2
          AND s.last_seen_at > $3
          AND u.is_active
          AND u.role = ANY($4::user_role[])
      `,
      [tokenHash, now, before(now, SESSION_IDLE_MS), STAFF_ROLES],
    );
    return toStaff(result.rows[0]);
  }

  public async touchSession(tokenHash: string, now: Date): Promise<void> {
    // An expired session must stay expired.
    await this.pool.query(
      `UPDATE user_sessions SET last_seen_at = $2
       WHERE token_hash = $1 AND last_seen_at <= $3 AND last_seen_at > $4`,
      [tokenHash, now, before(now, TOUCH_INTERVAL_MS), before(now, SESSION_IDLE_MS)],
    );
  }

  public async closeSession(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM user_sessions WHERE token_hash = $1', [tokenHash]);
  }

  public async findActiveStaff(email: string): Promise<Staff | null> {
    const result = await this.pool.query<StaffRow>(
      `SELECT id AS user_id, email, role FROM users
       WHERE lower(email) = lower($1) AND is_active AND role = ANY($2::user_role[])`,
      [email, STAFF_ROLES],
    );
    return toStaff(result.rows[0]);
  }

  public async savePasswordLink(link: NewPasswordLink): Promise<boolean> {
    return runInTransaction(this.pool, async (client) => {
      await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [link.userId]);
      const recent = await client.query(
        'SELECT 1 FROM user_access_tokens WHERE user_id = $1 AND created_at > $2',
        [link.userId, before(link.now, PASSWORD_LINK_WINDOW_MS)],
      );
      if (recent.rows.length >= MAX_PASSWORD_LINKS_PER_HOUR) {
        return false;
      }
      await client.query(
        'UPDATE user_access_tokens SET used_at = $2 WHERE user_id = $1 AND used_at IS NULL',
        [link.userId, link.now],
      );
      await client.query(
        `INSERT INTO user_access_tokens (token_hash, user_id, created_at, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [link.tokenHash, link.userId, link.now, link.expiresAt],
      );
      return true;
    });
  }

  public async findPasswordLinkStaff(tokenHash: string, now: Date): Promise<Staff | null> {
    const result = await this.pool.query<StaffRow>(
      `
        SELECT u.id AS user_id, u.email, u.role
        FROM user_access_tokens t
        INNER JOIN users u ON u.id = t.user_id
        WHERE t.token_hash = $1
          AND t.used_at IS NULL
          AND t.expires_at > $2
          AND u.is_active
          AND u.role = ANY($3::user_role[])
      `,
      [tokenHash, now, STAFF_ROLES],
    );
    return toStaff(result.rows[0]);
  }

  public async redeemPasswordLink(
    tokenHash: string,
    passwordHash: string,
    now: Date,
  ): Promise<boolean> {
    return runInTransaction(this.pool, async (client) => {
      const used = await client.query<{ user_id: string }>(
        `UPDATE user_access_tokens SET used_at = $2
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2
         RETURNING user_id`,
        [tokenHash, now],
      );
      const userId = used.rows[0]?.user_id;
      if (userId === undefined) {
        return false;
      }
      await client.query(
        `UPDATE users SET password_hash = $2, failed_login_count = 0, locked_until = NULL
         WHERE id = $1`,
        [userId, passwordHash],
      );
      await client.query('DELETE FROM user_sessions WHERE user_id = $1', [userId]);
      await client.query(
        `INSERT INTO admin_audit_log (user_id, action, entity_type, entity_id)
         VALUES ($1, 'user.password_set', 'user', $1)`,
        [userId],
      );
      return true;
    });
  }
}
