'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { z } from 'zod';

import type { OpenedSession } from '../application/use-cases/sign-in.use-case';
import { getContainer } from '../container';
import { endSession, startSession } from '../session';

const UNAVAILABLE = 'No pudimos conectar con el sistema. Intenta de nuevo en un momento.';

const EmailSchema = z.string().trim().max(255).pipe(z.email());

const SignInSchema = z.strictObject({
  email: EmailSchema,
  password: z.string().min(1).max(256),
});

const SetPasswordSchema = z.strictObject({
  token: z.string().min(1).max(100),
  password: z.string().max(256),
  confirmation: z.string().max(256),
});

export interface SignInState {
  readonly email: string;
  readonly error: string | null;
}

export interface PasswordLinkState {
  readonly status: 'IDLE' | 'SENT' | 'INVALID_EMAIL';
}

export interface SetPasswordState {
  readonly status: 'IDLE' | 'SAVED' | 'LINK_INVALID';
  readonly error: string | null;
}

/** Messages of the database driver only: they never hold the password. */
function logFailure(task: string, error: unknown): void {
  console.error(`${task}:`, error instanceof Error ? error.message : 'error desconocido');
}

export async function signIn(_previous: SignInState, form: FormData): Promise<SignInState> {
  const input = SignInSchema.safeParse({
    email: form.get('email'),
    password: form.get('password'),
  });
  const email = input.success ? input.data.email : String(form.get('email') ?? '').slice(0, 255);

  let session: OpenedSession | null = null;
  try {
    if (input.success) {
      session = await getContainer().signIn.execute(input.data.email, input.data.password);
    }
    if (session !== null) {
      await startSession(session);
    }
  } catch (error: unknown) {
    logFailure('Falló el inicio de sesión', error);
    return { email, error: UNAVAILABLE };
  }
  if (session === null) {
    return { email, error: 'El correo o la contraseña no son correctos.' };
  }
  redirect('/');
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect('/login');
}

/** The answer is always the same and does not wait for the email: it must not reveal accounts. */
export async function requestPasswordLink(
  _previous: PasswordLinkState,
  form: FormData,
): Promise<PasswordLinkState> {
  const email = EmailSchema.safeParse(form.get('email'));
  if (!email.success) {
    return { status: 'INVALID_EMAIL' };
  }
  after(async () => {
    try {
      await getContainer().requestPasswordLink.execute(email.data);
    } catch (error: unknown) {
      logFailure('Falló el envío del enlace de contraseña', error);
    }
  });
  return { status: 'SENT' };
}

export async function setPassword(
  _previous: SetPasswordState,
  form: FormData,
): Promise<SetPasswordState> {
  const input = SetPasswordSchema.safeParse({
    token: form.get('token'),
    password: form.get('password'),
    confirmation: form.get('confirmation'),
  });
  if (!input.success) {
    return { status: 'IDLE', error: 'Revisa los datos e intenta de nuevo.' };
  }
  const { token, password, confirmation } = input.data;
  if (password !== confirmation) {
    return { status: 'IDLE', error: 'Las dos contraseñas no son iguales.' };
  }
  try {
    const result = await getContainer().setPassword.execute(token, password);
    return result.kind === 'WEAK_PASSWORD'
      ? { status: 'IDLE', error: result.reason }
      : { status: result.kind, error: null };
  } catch (error: unknown) {
    logFailure('Falló el cambio de contraseña', error);
    return { status: 'IDLE', error: UNAVAILABLE };
  }
}
