import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { findStaff } from '@/server/session';

import { SignInForm } from './SignInForm';

export const metadata: Metadata = { title: 'Entrar' };

export default async function LoginPage() {
  if ((await findStaff()) !== null) {
    redirect('/');
  }
  return <SignInForm />;
}
