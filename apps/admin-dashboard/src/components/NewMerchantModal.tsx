'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, KeyRound, ShieldAlert, Store, X } from 'lucide-react';
import { copyTextToClipboard, parseCopInput, slugifyMerchantCode } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';
import type { CreatedMerchantCredentials } from '@/lib/types';

export function NewMerchantModal() {
  const router = useRouter();
  const { isNewMerchantModalOpen, setNewMerchantModalOpen, createMerchant, pushToast } =
    useTreetokensStore();

  const [name, setName] = useState<string>('');
  const [code, setCode] = useState<string>('');
  const [codeTouched, setCodeTouched] = useState<boolean>(false);
  const [contactEmail, setContactEmail] = useState<string>('');
  const [rateInput, setRateInput] = useState<string>('500');
  const [webhookUrl, setWebhookUrl] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdCreds, setCreatedCreds] = useState<CreatedMerchantCredentials | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isNewMerchantModalOpen) {
    return null;
  }

  const resetAndClose = () => {
    setName('');
    setCode('');
    setCodeTouched(false);
    setContactEmail('');
    setRateInput('500');
    setWebhookUrl('');
    setErrorMsg(null);
    setCreatedCreds(null);
    setCopiedId(null);
    setNewMerchantModalOpen(false);
  };

  const handleNameChange = (value: string) => {
    setName(value);
    if (!codeTouched) {
      setCode(slugifyMerchantCode(value));
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setErrorMsg('Ingresa el nombre comercial del aliado.');
      return;
    }
    if (!contactEmail.includes('@')) {
      setErrorMsg('Ingresa un correo de facturación válido.');
      return;
    }
    const parsedRate = parseCopInput(rateInput);
    if (parsedRate < 100) {
      setErrorMsg('La tarifa unitaria debe ser un entero COP válido (mínimo $100 COP).');
      return;
    }

    setErrorMsg(null);
    const result = createMerchant({
      name,
      code: code || slugifyMerchantCode(name),
      contactEmail,
      costPerOffsetCop: parsedRate,
      webhookUrl,
    });
    setCreatedCreds(result);
  };

  const handleCopy = async (id: string, value: string) => {
    await copyTextToClipboard(value);
    setCopiedId(id);
    pushToast('Credencial copiada al portapapeles', 'info');
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div
      aria-modal="true"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
      onClick={resetAndClose}
      role="dialog"
    >
      <div
        className="w-full max-w-[540px] rounded-[22px] bg-white shadow-modal border border-slate-200/80 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#F5F5F7] border-b border-slate-200/70 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0F5132] text-white flex items-center justify-center">
              {createdCreds ? <KeyRound className="w-4 h-4" /> : <Store className="w-4 h-4" />}
            </div>
            <div>
              <h3 className="font-headline text-sm font-semibold text-[#111315]">
                {createdCreds ? 'Comercio creado y llaves provisionadas' : 'Nuevo Comercio Aliado'}
              </h3>
              <p className="text-[11px] text-slate-600">
                {createdCreds
                  ? `${createdCreds.merchant.name} · ${createdCreds.merchant.code}`
                  : 'Se generarán automáticamente llaves sta_live_ y sta_test_'}
              </p>
            </div>
          </div>
          <button
            className="p-1.5 rounded-full text-slate-500 hover:bg-slate-200/70"
            onClick={resetAndClose}
            type="button"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {createdCreds ? (
          <div className="p-6 flex flex-col gap-4">
            <div className="rounded-2xl bg-amber-50 border border-amber-200/80 p-3.5 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-900 leading-relaxed">
                Copia y entrega los secretos HMAC al equipo técnico del comercio. Se muestran una
                única vez y quedan cifrados en Cloud KMS.
              </p>
            </div>

            {/* Live pair */}
            <div className="rounded-2xl bg-[#F5F5F7] border border-slate-200/70 p-3.5 flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#0F5132]" />
                <span className="text-xs font-semibold text-[#111315]">Producción (Live)</span>
              </div>
              <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200/70">
                <code className="font-mono text-[11px] text-[#111315] truncate">
                  {createdCreds.liveKey.apiKey}
                </code>
                <button
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5132] shrink-0"
                  onClick={() => handleCopy('live-key', createdCreds.liveKey.apiKey)}
                  type="button"
                >
                  {copiedId === 'live-key' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedId === 'live-key' ? 'Copiada' : 'Key'}</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 bg-[#EAF6EF] px-3 py-2 rounded-xl border border-[#CFE9D5]">
                <code className="font-mono text-[11px] font-semibold text-[#0F5132] truncate">
                  {createdCreds.liveKey.secretPlaintext}
                </code>
                <button
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5132] shrink-0"
                  onClick={() => handleCopy('live-sec', createdCreds.liveKey.secretPlaintext)}
                  type="button"
                >
                  {copiedId === 'live-sec' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedId === 'live-sec' ? 'Copiado' : 'Secret'}</span>
                </button>
              </div>
            </div>

            {/* Sandbox pair */}
            <div className="rounded-2xl bg-[#F5F5F7] border border-slate-200/70 p-3.5 flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-600" />
                <span className="text-xs font-semibold text-[#111315]">Pruebas (Sandbox)</span>
              </div>
              <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200/70">
                <code className="font-mono text-[11px] text-[#111315] truncate">
                  {createdCreds.sandboxKey.apiKey}
                </code>
                <button
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 shrink-0"
                  onClick={() => handleCopy('sbx-key', createdCreds.sandboxKey.apiKey)}
                  type="button"
                >
                  {copiedId === 'sbx-key' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedId === 'sbx-key' ? 'Copiada' : 'Key'}</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200/70">
                <code className="font-mono text-[11px] text-slate-700 truncate">
                  {createdCreds.sandboxKey.secretPlaintext}
                </code>
                <button
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 shrink-0"
                  onClick={() => handleCopy('sbx-sec', createdCreds.sandboxKey.secretPlaintext)}
                  type="button"
                >
                  {copiedId === 'sbx-sec' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedId === 'sbx-sec' ? 'Copiado' : 'Secret'}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                className="px-4 py-2 rounded-full bg-white border border-slate-200 text-xs font-medium text-[#111315] hover:bg-slate-50"
                onClick={resetAndClose}
                type="button"
              >
                Cerrar
              </button>
              <button
                className="px-4 py-2 rounded-full bg-[#111315] text-white text-xs font-semibold hover:opacity-90"
                onClick={() => {
                  const id = createdCreds.merchant.id;
                  resetAndClose();
                  router.push(`/comercios?selected=${encodeURIComponent(id)}`);
                }}
                type="button"
              >
                Abrir en Comercios →
              </button>
            </div>
          </div>
        ) : (
          <form className="p-6 flex flex-col gap-4" onSubmit={handleSubmit}>
            {errorMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#111315]" htmlFor="nm-name">
                  Nombre comercial *
                </label>
                <input
                  className="h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                  id="nm-name"
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Ej. Selva Urbana S.A.S."
                  required
                  type="text"
                  value={name}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#111315]" htmlFor="nm-code">
                  Código único (slug) *
                </label>
                <input
                  className="h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 font-mono text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                  id="nm-code"
                  onChange={(e) => {
                    setCodeTouched(true);
                    setCode(slugifyMerchantCode(e.target.value));
                  }}
                  placeholder="selva-urbana"
                  required
                  type="text"
                  value={code}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#111315]" htmlFor="nm-email">
                  Correo de contacto y facturación *
                </label>
                <input
                  className="h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                  id="nm-email"
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="finanzas@comercio.co"
                  required
                  type="email"
                  value={contactEmail}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#111315]" htmlFor="nm-rate">
                  Tarifa por bono (entero COP) *
                </label>
                <div className="flex items-center h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 focus-within:bg-white focus-within:border-[#0F5132]">
                  <span className="font-mono text-xs text-slate-500 mr-1">$</span>
                  <input
                    className="flex-1 bg-transparent font-mono text-xs font-semibold text-[#111315] focus:outline-none tabular-nums"
                    id="nm-rate"
                    inputMode="numeric"
                    onChange={(e) => setRateInput(e.target.value.replace(/[^0-9]/g, ''))}
                    required
                    type="text"
                    value={rateInput}
                  />
                  <span className="font-mono text-[11px] text-slate-500 ml-1">COP</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-[#111315]" htmlFor="nm-webhook">
                Webhook de confirmación (opcional)
              </label>
              <input
                className="h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200/80 font-mono text-xs text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                id="nm-webhook"
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://api.comercio.co/webhooks/treetokens"
                type="url"
                value={webhookUrl}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                className="px-4 py-2 rounded-full bg-[#F5F5F7] text-xs font-medium text-slate-700 hover:bg-slate-200/70 transition-colors"
                onClick={resetAndClose}
                type="button"
              >
                Cancelar
              </button>
              <button
                className="px-5 py-2 rounded-full bg-[#111315] text-white text-xs font-semibold hover:opacity-90 transition-opacity shadow-sm"
                type="submit"
              >
                Crear comercio y generar llaves
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
