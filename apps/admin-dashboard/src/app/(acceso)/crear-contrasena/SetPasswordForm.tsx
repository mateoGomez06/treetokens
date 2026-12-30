'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';

import { FormError, FormNotice, SubmitButton, TextField } from '@/components/FormControls';
import { setPassword, type SetPasswordState } from '@/server/actions/access.actions';

const NOT_SAVED: SetPasswordState = { status: 'IDLE', error: null };

const LINK_STYLE = 'font-semibold text-forest underline';

export function SetPasswordForm() {
  const [state, action, pending] = useActionState(setPassword, NOT_SAVED);
  /** Null until the browser reads the address. Empty when the link has no code. */
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    const code = new URLSearchParams(window.location.hash.slice(1)).get('codigo') ?? '';
    setToken((current) => current ?? code);
    // Out of the address bar and the browser history: whoever has the code can use it.
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  if (state.status === 'SAVED') {
    return (
      <FormNotice>
        Tu contraseña quedó guardada.{' '}
        <Link className={LINK_STYLE} href="/login">
          Entrar al panel
        </Link>
      </FormNotice>
    );
  }
  if (token === '' || state.status === 'LINK_INVALID') {
    return (
      <FormError>
        Este enlace ya no sirve o está incompleto.{' '}
        <Link className="font-semibold underline" href="/recuperar">
          Pide uno nuevo
        </Link>
      </FormError>
    );
  }
  return (
    <form action={action} className="space-y-4">
      <input name="token" type="hidden" value={token ?? ''} />
      <TextField
        autoComplete="new-password"
        autoFocus
        hint="Mínimo 12 caracteres. Una frase larga es fácil de recordar."
        id="password"
        label="Contraseña nueva"
        maxLength={256}
        required
        type="password"
      />
      <TextField
        autoComplete="new-password"
        id="confirmation"
        label="Repite la contraseña"
        maxLength={256}
        required
        type="password"
      />
      {state.error !== null && <FormError>{state.error}</FormError>}
      <SubmitButton pending={pending || token === null}>
        {pending ? 'Guardando…' : 'Guardar contraseña'}
      </SubmitButton>
    </form>
  );
}
