'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { useTreetokensStore } from '@/lib/store';

export default function LoginPage() {
  const router = useRouter();
  const { pushToast } = useTreetokensStore();

  const [email, setEmail] = useState<string>('admin@savingtheamazon.org');
  const [password, setPassword] = useState<string>('••••••••••••••');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleEnterDashboard = (method: 'google' | 'credentials') => {
    if (method === 'credentials' && email.trim().length === 0) {
      setErrorMsg('Ingresa tu correo corporativo para continuar.');
      return;
    }
    setErrorMsg(null);
    setIsSubmitting(true);
    pushToast(
      method === 'google'
        ? 'Sesión iniciada con Google Workspace (María Gómez · SUPERADMIN)'
        : `Sesión iniciada como ${email.trim()}`,
      'success',
    );
    router.push('/');
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#111315] flex flex-col justify-between px-4 py-8">
      {/* Subtle Top Alliance Bar */}
      <div className="w-full max-w-[1200px] mx-auto flex items-center justify-between text-xs text-[#5A655D]">
        <div className="flex items-center gap-2">
          <BrandLogo size="sm" />
          <span className="font-headline font-semibold text-[#111315]">Treetokens</span>
          <span className="px-2 py-0.5 rounded-full bg-[#E8E8EC] text-[10px] font-semibold text-[#404942]">
            Consola B2B
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#0F5132]" />
          <span>API de Ingesta · Operativa (p99 42 ms)</span>
        </div>
      </div>

      {/* Centered Apple Light Studio Auth Card */}
      <main className="w-full max-w-[420px] mx-auto my-8">
        <div className="bg-white rounded-[24px] p-8 shadow-card border border-slate-200/70">
          {/* Brand Header */}
          <div className="flex flex-col items-center text-center mb-6">
            <div className="mb-3">
              <BrandLogo size="lg" />
            </div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-[#111315]">
              Treetokens
            </h1>
            <p className="text-xs font-medium text-[#5A655D] mt-1">
              Saving The Amazon · Alianza ClimateTrade
            </p>
          </div>

          {/* Primary Google Workspace SSO */}
          <button
            className="w-full h-11 rounded-full bg-[#111315] text-white text-xs font-semibold flex items-center justify-center gap-2.5 hover:opacity-92 transition-opacity shadow-sm disabled:opacity-60"
            disabled={isSubmitting}
            onClick={() => handleEnterDashboard('google')}
            type="button"
          >
            <svg aria-hidden="true" className="w-4 h-4" viewBox="0 0 24 24">
              <path
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                fill="#4285F4"
              />
              <path
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                fill="#34A853"
              />
              <path
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                fill="#FBBC05"
              />
              <path
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                fill="#EA4335"
              />
            </svg>
            <span>Continuar con Google Workspace</span>
          </button>

          {/* Divider */}
          <div className="flex items-center gap-3 my-5">
            <div className="flex-1 h-px bg-slate-200/80" />
            <span className="text-[11px] text-slate-400 font-medium">
              o ingresa con correo corporativo
            </span>
            <div className="flex-1 h-px bg-slate-200/80" />
          </div>

          {/* Credentials Form */}
          <form
            className="space-y-3.5"
            onSubmit={(event) => {
              event.preventDefault();
              handleEnterDashboard('credentials');
            }}
          >
            <div>
              <label
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                htmlFor="login-email"
              >
                Correo corporativo
              </label>
              <input
                className="w-full h-10 px-3.5 rounded-xl bg-[#F5F5F7] border border-slate-200/90 text-xs text-[#111315] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F5132] transition-colors"
                id="login-email"
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operador@savingtheamazon.org"
                type="email"
                value={email}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                  htmlFor="login-password"
                >
                  Contraseña
                </label>
                <span className="text-[11px] text-[#0F5132] font-medium">MFA protegido</span>
              </div>
              <input
                className="w-full h-10 px-3.5 rounded-xl bg-[#F5F5F7] border border-slate-200/90 text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132] transition-colors"
                id="login-password"
                onChange={(e) => setPassword(e.target.value)}
                type="password"
                value={password}
              />
            </div>

            {errorMsg && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {errorMsg}
              </p>
            )}

            <button
              className="w-full h-10 rounded-full bg-[#EAF6EF] text-[#0F5132] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#DDF0E5] transition-colors border border-[#CFE9D5]"
              disabled={isSubmitting}
              type="submit"
            >
              <span>Entrar a la consola operativa</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>

          {/* Security Footer inside card */}
          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0F5132]" />
              <span>RBAC · 4 perfiles auditados</span>
            </span>
            <span className="flex items-center gap-1 font-mono text-[10px]">
              <Lock className="w-3 h-3" />
              <span>GCP KMS</span>
            </span>
          </div>
        </div>
      </main>

      {/* Minimal Bottom Footer */}
      <footer className="w-full max-w-[1200px] mx-auto text-center text-[11px] text-slate-400">
        Acceso restringido al equipo operativo de Saving The Amazon y administradores de comercios aliados.
      </footer>
    </div>
  );
}
