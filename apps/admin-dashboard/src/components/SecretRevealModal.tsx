'use client';

import React, { useState } from 'react';
import { Check, Copy, KeyRound, ShieldAlert, X } from 'lucide-react';
import { copyTextToClipboard } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';

export function SecretRevealModal() {
  const { rotatedKeyModal, setRotatedKeyModal, pushToast } = useTreetokensStore();
  const [copiedField, setCopiedField] = useState<'key' | 'secret' | null>(null);

  if (!rotatedKeyModal) {
    return null;
  }

  const handleCopy = async (value: string, field: 'key' | 'secret') => {
    await copyTextToClipboard(value);
    setCopiedField(field);
    pushToast(
      field === 'key' ? 'API Key copiada al portapapeles' : 'Secret HMAC copiado (guárdalo en tu bóveda)',
      'info',
    );
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  return (
    <div
      aria-modal="true"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
      onClick={() => setRotatedKeyModal(null)}
      role="dialog"
    >
      <div
        className="w-full max-w-[520px] rounded-[22px] bg-white shadow-modal border border-slate-200/80 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#F5F5F7] border-b border-slate-200/70 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0F5132] text-white flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-headline text-sm font-semibold text-[#111315]">
                Nueva credencial HMAC generada
              </h3>
              <p className="text-[11px] text-slate-600">
                {rotatedKeyModal.merchantName} ·{' '}
                {rotatedKeyModal.isTest ? 'Entorno Sandbox' : 'Entorno Producción (Live)'}
              </p>
            </div>
          </div>
          <button
            className="p-1.5 rounded-full text-slate-500 hover:bg-slate-200/70"
            onClick={() => setRotatedKeyModal(null)}
            type="button"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-4">
          <div className="rounded-2xl bg-amber-50 border border-amber-200/80 p-3.5 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-900 leading-relaxed">
              Este secreto HMAC-SHA256 se muestra <strong>una única vez</strong>. Al cerrar esta
              ventana se almacenará cifrado con AES-256-GCM en Google Cloud KMS y no podrá
              recuperarse en texto plano.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Llave Pública (X-API-Key)
            </label>
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#F5F5F7] border border-slate-200/80">
              <code className="font-mono text-xs text-[#111315] truncate">
                {rotatedKeyModal.apiKey}
              </code>
              <button
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-medium text-[#111315] hover:bg-slate-50 shrink-0"
                onClick={() => handleCopy(rotatedKeyModal.apiKey, 'key')}
                type="button"
              >
                {copiedField === 'key' ? (
                  <>
                    <Check className="w-3 h-3 text-[#0F5132]" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Secreto de Firma HMAC (Mostrar una sola vez)
            </label>
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#EAF6EF] border border-[#CFE9D5]">
              <code className="font-mono text-xs font-semibold text-[#0F5132] truncate">
                {rotatedKeyModal.secretPlaintext}
              </code>
              <button
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0F5132] text-white text-[11px] font-semibold hover:opacity-95 shrink-0"
                onClick={() => handleCopy(rotatedKeyModal.secretPlaintext, 'secret')}
                type="button"
              >
                {copiedField === 'secret' ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copiar secreto</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#F5F5F7] border-t border-slate-200/70 flex justify-end">
          <button
            className="px-4 py-2 rounded-full bg-[#111315] text-white text-xs font-semibold hover:opacity-90 transition-opacity"
            onClick={() => setRotatedKeyModal(null)}
            type="button"
          >
            Entendido, ya guardé el secreto
          </button>
        </div>
      </div>
    </div>
  );
}
