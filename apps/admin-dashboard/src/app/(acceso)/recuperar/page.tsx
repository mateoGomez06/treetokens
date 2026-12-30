import type { Metadata } from 'next';
import { connection } from 'next/server';

import { getContainer } from '@/server/container';

import { PasswordLinkForm } from './PasswordLinkForm';

export const metadata: Metadata = { title: 'Recuperar contraseña' };

export default async function RecoverPage() {
  await connection();
  return <PasswordLinkForm isEmailSimulated={getContainer().env.EMAIL_PROVIDER === 'mock'} />;
}
