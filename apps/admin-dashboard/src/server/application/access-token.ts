import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

/** Only the hash is stored: whoever reads the database cannot use a session or a link. */
export function createAccessToken(): { readonly token: string; readonly tokenHash: string } {
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  return { token, tokenHash: digest(token) };
}

/** Null when the text cannot be a token, which saves a query. */
export function hashAccessToken(token: string | undefined): string | null {
  return token !== undefined && TOKEN_FORMAT.test(token) ? digest(token) : null;
}

function digest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
