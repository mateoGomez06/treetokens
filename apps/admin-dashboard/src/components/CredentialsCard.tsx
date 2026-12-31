'use client';

import { Check, Copy, KeyRound } from 'lucide-react';
import { useState } from 'react';

import type { ApiCredential } from '@/server/application/api-credential';

interface CredentialsCardProps {
  readonly title: string;
  readonly credentials: readonly ApiCredential[];
  readonly onClose: () => void;
}

/** The only time a secret is shown: it lives in this screen and nowhere else in the panel. */
export function CredentialsCard({ title, credentials, onClose }: CredentialsCardProps) {
  return (
    <section
      aria-label={title}
      className="space-y-4 rounded-[20px] border border-mint-soft bg-mint p-5 shadow-card"
    >
      <div className="flex gap-3">
        <KeyRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
        <div role="status">
          <h2 className="font-headline text-sm font-semibold text-mint-ink">{title}</h2>
          <p className="mt-1 text-sm text-mint-muted">
            Copia los secretos ahora: no se vuelven a mostrar. Entrégalos al comercio por un medio
            seguro. Si se pierden, hay que renovar la llave.
          </p>
        </div>
      </div>

      {credentials.map(({ apiKey, secret, isTest }) => (
        <div className="rounded-xl bg-white p-4" key={apiKey}>
          <h3 className="mb-2 text-xs font-semibold">
            {isTest ? 'Llave de prueba: no compra bonos ni cobra' : 'Llave real: compra bonos y cobra'}
          </h3>
          <div className="space-y-2">
            <CopyRow label="Llave" value={apiKey} />
            <CopyRow label="Secreto" value={secret} />
          </div>
        </div>
      ))}

      <button
        className="h-10 rounded-full bg-forest px-5 text-sm font-semibold text-white transition-colors hover:bg-forest-dark"
        onClick={onClose}
        type="button"
      >
        Ya los guardé
      </button>
    </section>
  );
}

const COPY_LABELS = { IDLE: 'Copiar', COPIED: 'Copiado', FAILED: 'Cópialo a mano' } as const;

function CopyRow({ label, value }: { readonly label: string; readonly value: string }) {
  const [state, setState] = useState<keyof typeof COPY_LABELS>('IDLE');

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setState('COPIED');
    } catch {
      // The browser can refuse. The text can still be selected.
      setState('FAILED');
    }
  }

  const Icon = state === 'COPIED' ? Check : Copy;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-16 shrink-0 text-xs text-ink-secondary">{label}</span>
      <code className="min-w-0 flex-1 select-all break-all rounded-lg bg-canvas px-3 py-2 font-mono text-xs">
        {value}
      </code>
      <button
        aria-label={`${COPY_LABELS[state]}: ${label.toLowerCase()}`}
        className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-forest hover:underline"
        onClick={() => void copy()}
        type="button"
      >
        <Icon aria-hidden="true" className="h-3.5 w-3.5" />
        {COPY_LABELS[state]}
      </button>
    </div>
  );
}
