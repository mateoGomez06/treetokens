'use client';

import Link from 'next/link';
import { useActionState } from 'react';

import { FormError, FormNotice, SubmitButton, TextField } from '@/components/FormControls';
import { type PasswordLinkState, requestPasswordLink } from '@/server/actions/access.actions';

const NOT_SENT: PasswordLinkState = { status: 'IDLE' };

export function PasswordLinkForm({ isEmailSimulated }: { readonly isEmailSimulated: boolean }) {
  const [state, action, pending] = useActionState(requestPasswordLink, NOT_SENT);

  return (
    <div className="space-y-4">
      {state.status === 'SENT' ? (
        <FormNotice>
          <p>
            Si ese correo tiene una cuenta, enviamos un enlace para crear la contraseña. Vence en 24
            horas.
          </p>
          {isEmailSimulated && (
            <p className="mt-2 font-medium">
              Aquí los correos son simulados: el enlace aparece en la consola donde encendiste el
              panel.
            </p>
          )}
        </FormNotice>
      ) : (
        <form action={action} className="space-y-4">
          <p className="text-sm text-ink-secondary">
            Escribe tu correo y te enviamos un enlace para crear una contraseña nueva.
          </p>
          <TextField
            autoComplete="username"
            autoFocus
            id="email"
            label="Correo"
            maxLength={255}
            required
            type="email"
          />
          {state.status === 'INVALID_EMAIL' && <FormError>Revisa el correo.</FormError>}
          <SubmitButton pending={pending}>{pending ? 'Enviando…' : 'Enviar enlace'}</SubmitButton>
        </form>
      )}
      <p className="text-center">
        <Link className="text-xs font-medium text-forest hover:underline" href="/login">
          Volver al inicio de sesión
        </Link>
      </p>
    </div>
  );
}
