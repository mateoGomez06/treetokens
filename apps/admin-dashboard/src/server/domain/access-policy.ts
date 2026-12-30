const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const SESSION_MAX_MS = 8 * HOUR_MS;
export const SESSION_IDLE_MS = 30 * MINUTE_MS;

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * MINUTE_MS;

export const PASSWORD_LINK_TTL_MS = 24 * HOUR_MS;
export const MAX_PASSWORD_LINKS_PER_HOUR = 3;
export const PASSWORD_LINK_WINDOW_MS = HOUR_MS;

export const MIN_PASSWORD_LENGTH = 12;
/** bcrypt ignores everything after byte 72, so a longer password would be weaker than it looks. */
const MAX_PASSWORD_BYTES = 72;

/** Reason shown to the person, or null when the password can be used. */
export function findPasswordProblem(password: string, email: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Usa al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return 'La contraseña es demasiado larga. Usa menos de 72 caracteres.';
  }
  if (new Set(password).size < 5) {
    return 'Usa más caracteres distintos.';
  }
  if (password.toLowerCase().includes(email.toLowerCase())) {
    return 'La contraseña no puede contener tu correo.';
  }
  return null;
}
