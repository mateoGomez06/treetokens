import type { ReactNode } from 'react';

import { BrandLogo } from '@/components/BrandLogo';
import { StageBadge } from '@/components/StageBadge';

export default function AccessLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="flex min-h-screen flex-col px-4 py-8">
      <div className="flex justify-end">
        <StageBadge />
      </div>
      <main className="flex flex-1 items-center justify-center py-8">
        <div className="w-full max-w-[400px] rounded-[24px] border border-slate-200/80 bg-surface p-8 shadow-card">
          <div className="mb-7 flex flex-col items-center text-center">
            <BrandLogo size="lg" />
            <p className="mt-3 font-headline text-xl font-bold tracking-tight">Treetokens</p>
            <p className="mt-0.5 text-xs text-ink-secondary">Panel de Saving The Amazon</p>
          </div>
          {children}
        </div>
      </main>
      <footer className="text-center text-xs text-ink-secondary">
        Acceso solo para el equipo de Saving The Amazon.
      </footer>
    </div>
  );
}
