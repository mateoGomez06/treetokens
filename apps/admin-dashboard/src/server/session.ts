import 'server-only';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';

import { hashAccessToken } from './application/access-token';
import type { OpenedSession } from './application/use-cases/sign-in.use-case';
import { getContainer } from './container';
import { can, type Permission, type Staff } from './domain/permissions';

/** With https, the `__Host-` prefix makes the browser refuse a cookie set by another site. */
function cookieSettings(): { readonly name: string; readonly secure: boolean } {
  const secure = getContainer().env.PANEL_BASE_URL.startsWith('https://');
  return { name: secure ? '__Host-treetokens_session' : 'treetokens_session', secure };
}

async function readTokenHash(): Promise<string | null> {
  return hashAccessToken((await cookies()).get(cookieSettings().name)?.value);
}

export async function startSession({ token, expiresAt }: OpenedSession): Promise<void> {
  const { name, secure } = cookieSettings();
  (await cookies()).set({
    name,
    value: token,
    expires: expiresAt,
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
  });
}

export async function endSession(): Promise<void> {
  const tokenHash = await readTokenHash();
  if (tokenHash !== null) {
    await getContainer().accounts.closeSession(tokenHash);
  }
  const { name, secure } = cookieSettings();
  (await cookies()).set({ name, value: '', maxAge: 0, path: '/', httpOnly: true, secure });
}

/** Only for what a person does. Automatic refreshes must not keep a session alive. */
export async function recordActivity(): Promise<void> {
  const tokenHash = await readTokenHash();
  if (tokenHash !== null) {
    await getContainer().accounts.touchSession(tokenHash, new Date());
  }
}

/** One query per request, no matter how many parts of the page ask. */
export const findStaff = cache(async (): Promise<Staff | null> => {
  const tokenHash = await readTokenHash();
  return tokenHash === null
    ? null
    : getContainer().accounts.findSessionStaff(tokenHash, new Date());
});

/** Every query and every change starts here: hiding a button protects nothing. */
export async function requirePermission(permission: Permission): Promise<Staff> {
  const staff = await findStaff();
  if (staff === null) {
    redirect('/login');
  }
  if (!can(staff.role, permission)) {
    throw new Error(`Permission required: ${permission}`);
  }
  return staff;
}
