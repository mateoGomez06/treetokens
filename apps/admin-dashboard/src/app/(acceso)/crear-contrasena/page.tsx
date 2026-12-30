import type { Metadata } from 'next';

import { SetPasswordForm } from './SetPasswordForm';

export const metadata: Metadata = { title: 'Crear contraseña' };

export default function SetPasswordPage() {
  return <SetPasswordForm />;
}
