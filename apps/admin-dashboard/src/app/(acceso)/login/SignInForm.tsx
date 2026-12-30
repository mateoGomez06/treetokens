'use client';

import Link from 'next/link';
import { useActionState } from 'react';

import { FormError, SubmitButton, TextField } from '@/components/FormControls';
import { signIn, type SignInState } from '@/server/actions/access.actions';

const NOT_TRIED: SignInState = { email: '', error: null };

export function SignInForm() {
  const [state, action, pending] = useActionState(signIn, NOT_TRIED);

  return (
    <form action={action} className="space-y-4">
      <TextField
        autoComplete="username"
        autoFocus
        defaultValue={state.email}
        id="email"
        label="Correo"
        maxLength={255}
        required
        type="email"
      />
      <TextField
        autoComplete="current-password"
        id="password"
        label="Contraseña"
        maxLength={256}
        required
        type="password"
      />
      {state.error !== null && <FormError>{state.error}</FormError>}
      <SubmitButton pending={pending}>{pending ? 'Entrando…' : 'Entrar'}</SubmitButton>
      <p className="text-center">
        <Link className="text-xs font-medium text-forest hover:underline" href="/recuperar">
          ¿Olvidaste tu contraseña?
        </Link>
      </p>
    </form>
  );
}
