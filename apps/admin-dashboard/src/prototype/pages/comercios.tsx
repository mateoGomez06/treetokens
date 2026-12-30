'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Webhook,
} from 'lucide-react';
import { DashboardShell } from '@/components/DashboardShell';
import { copyTextToClipboard, formatCop, formatInt, parseCopInput } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';
import type { Merchant } from '@/lib/types';

type MerchantFilter = 'ALL' | 'ACTIVE' | 'SUSPENDED';

function getAvatarToneClasses(tone: Merchant['avatarTone']): string {
  switch (tone) {
    case 'forest':
      return 'bg-[#0F5132] text-white';
    case 'burgundy':
      return 'bg-[#7A1F3D] text-white';
    case 'mint':
      return 'bg-[#EAF6EF] text-[#0F5132] border border-[#CFE9D5]';
    case 'sage':
      return 'bg-[#E5ECE8] text-[#1F3A2B]';
    case 'obsidian':
      return 'bg-[#111315] text-white';
  }
}

export default function ComerciosPage() {
  const {
    merchants,
    apiKeys,
    setNewMerchantModalOpen,
    toggleMerchantStatus,
    updateMerchantRate,
    updateMerchantWebhook,
    rotateApiKey,
    pushToast,
  } = useTreetokensStore();

  const [filter, setFilter] = useState<MerchantFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string>(merchants[0]?.id ?? '');
  const [rateDraft, setRateDraft] = useState<string>('');
  const [webhookDraft, setWebhookDraft] = useState<string>('');
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  const filteredMerchants = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return merchants.filter((m) => {
      if (filter !== 'ALL' && m.status !== filter) return false;
      if (query.length === 0) return true;
      return (
        m.name.toLowerCase().includes(query) ||
        m.code.toLowerCase().includes(query) ||
        m.contactEmail.toLowerCase().includes(query)
      );
    });
  }, [filter, merchants, searchTerm]);

  const selectedMerchant = useMemo(
    () => merchants.find((m) => m.id === selectedId) ?? filteredMerchants[0] ?? merchants[0] ?? null,
    [filteredMerchants, merchants, selectedId],
  );

  useEffect(() => {
    if (selectedMerchant) {
      setRateDraft(String(selectedMerchant.costPerOffsetCop));
      setWebhookDraft(selectedMerchant.webhookUrl ?? '');
    }
  }, [selectedMerchant]);

  const selectedKeys = useMemo(() => {
    if (!selectedMerchant) return { live: null, sandbox: null };
    const merchantKeys = apiKeys.filter((k) => k.merchantId === selectedMerchant.id);
    return {
      live: merchantKeys.find((k) => !k.isTest) ?? null,
      sandbox: merchantKeys.find((k) => k.isTest) ?? null,
    };
  }, [apiKeys, selectedMerchant]);

  const handleCopyKey = async (keyId: string, apiKeyValue: string) => {
    const ok = await copyTextToClipboard(apiKeyValue);
    if (ok) {
      setCopiedKeyId(keyId);
      pushToast('API Key copiada al portapapeles', 'info');
      window.setTimeout(() => setCopiedKeyId(null), 1800);
    }
  };

  const handleSaveRate = () => {
    if (!selectedMerchant) return;
    const parsed = parseCopInput(rateDraft);
    if (parsed < 100) {
      pushToast('La tarifa mínima sugerida es $100 COP por bono', 'warning');
      return;
    }
    updateMerchantRate(selectedMerchant.id, parsed);
  };

  const handleSaveWebhook = () => {
    if (!selectedMerchant) return;
    updateMerchantWebhook(selectedMerchant.id, webhookDraft);
  };

  const activeCount = merchants.filter((m) => m.status === 'ACTIVE').length;
  const suspendedCount = merchants.filter((m) => m.status === 'SUSPENDED').length;

  return (
    <DashboardShell>
      <div className="max-w-[1360px] mx-auto space-y-4">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-[22px] font-bold tracking-tight text-[#111315]">
              Comercios Aliados y Credenciales API
            </h1>
            <p className="text-xs text-[#5A655D] mt-0.5">
              Tarifas negociadas por bono, llaves duales Live/Sandbox y suspensión manual por STA.
            </p>
          </div>
          <button
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#111315] text-white text-xs font-medium hover:opacity-90 transition-opacity shadow-sm"
            onClick={() => setNewMerchantModalOpen(true)}
            type="button"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Crear comercio aliado</span>
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-full bg-[#E8E8EC]">
            {(
              [
                { id: 'ALL', label: `Todos (${merchants.length})` },
                { id: 'ACTIVE', label: `Activos (${activeCount})` },
                { id: 'SUSPENDED', label: `Suspendidos (${suspendedCount})` },
              ] as const
            ).map((tab) => (
              <button
                className={`px-3 py-1 rounded-full text-xs transition-all ${
                  filter === tab.id
                    ? 'bg-white text-[#111315] font-semibold shadow-pill'
                    : 'text-[#404942] font-medium hover:text-[#111315]'
                }`}
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className="w-full h-9 pl-8 pr-3 rounded-full bg-white border border-slate-200/80 text-xs text-[#111315] placeholder:text-slate-400 focus:outline-none focus:border-[#0F5132]"
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filtrar por nombre, código o correo..."
              type="text"
              value={searchTerm}
            />
          </div>
        </div>

        {/* Main 12-Col Layout: Merchants Table (7 cols) + Side Inspector (5 cols) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Merchants Table */}
          <div className="xl:col-span-7 bg-white rounded-[20px] border border-slate-200/70 shadow-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse studio-table">
                <thead>
                  <tr className="bg-[#FAFAFB] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3.5">Comercio</th>
                    <th className="py-2.5 px-3 text-right">Tarifa / Bono</th>
                    <th className="py-2.5 px-3 text-right">Saldo Rodante</th>
                    <th className="py-2.5 px-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {filteredMerchants.map((merchant) => {
                    const isSelected = selectedMerchant?.id === merchant.id;
                    return (
                      <tr
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#EAF6EF]/60' : 'hover:bg-[#FAFAFC]'
                        }`}
                        key={merchant.id}
                        onClick={() => setSelectedId(merchant.id)}
                      >
                        <td className="py-3 px-3.5">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-xl flex items-center justify-center text-[11px] font-bold shrink-0 ${getAvatarToneClasses(
                                merchant.avatarTone,
                              )}`}
                            >
                              {merchant.initials}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-[#111315] truncate">
                                {merchant.name}
                              </p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {merchant.code} · {formatInt(merchant.monthlyBonosCount)} bonos/mes
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#111315]">
                          {formatCop(merchant.costPerOffsetCop, false)}
                          <span className="block text-[10px] font-normal text-slate-500">COP</span>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <p className="font-bold text-[#111315]">
                            {formatCop(merchant.currentBalanceCop, false)}
                          </p>
                          <p className="text-[10px] text-slate-500">Postpago</p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {merchant.status === 'ACTIVE' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF6EF] text-[#0F5132] text-[11px] font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#0F5132]" />
                              <span>Activo</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[11px] font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#BA1A1A]" />
                              <span>Suspendido</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredMerchants.length === 0 && (
                    <tr>
                      <td className="py-8 text-center text-xs text-slate-500" colSpan={4}>
                        No se encontraron comercios con ese filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Side-Drawer Inspector */}
          {selectedMerchant && (
            <div className="xl:col-span-5 bg-white rounded-[20px] border border-slate-200/70 shadow-card p-5 space-y-5">
              {/* Merchant Identity + Manual Suspension Button */}
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center text-xs font-bold shrink-0 ${getAvatarToneClasses(
                      selectedMerchant.avatarTone,
                    )}`}
                  >
                    {selectedMerchant.initials}
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-headline text-base font-bold text-[#111315] truncate">
                      {selectedMerchant.name}
                    </h2>
                    <p className="text-xs text-[#5A655D] truncate">
                      {selectedMerchant.contactEmail}
                    </p>
                  </div>
                </div>

                <button
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors shrink-0 ${
                    selectedMerchant.status === 'ACTIVE'
                      ? 'bg-[#FFE4E6] text-[#881337] hover:bg-rose-200/70'
                      : 'bg-[#EAF6EF] text-[#0F5132] hover:bg-[#D5EFE0]'
                  }`}
                  onClick={() => toggleMerchantStatus(selectedMerchant.id)}
                  type="button"
                >
                  {selectedMerchant.status === 'ACTIVE' ? (
                    <>
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span>Suspender</span>
                    </>
                  ) : (
                    <>
                      <PlayCircle className="w-3.5 h-3.5" />
                      <span>Reactivar</span>
                    </>
                  )}
                </button>
              </div>

              {selectedMerchant.status === 'SUSPENDED' && (
                <div className="rounded-xl bg-[#FFF5F6] border border-[#FECDD3] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#881337]">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#BA1A1A]" />
                  <span>
                    Comercio suspendido manualmente por STA. Las llamadas con llave de Producción
                    retornan <strong className="font-mono">403 Forbidden</strong>.
                  </span>
                </div>
              )}

              {/* Tariff Editor (Integer COP) */}
              <div className="space-y-2">
                <label
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                  htmlFor="merchant-rate-input"
                >
                  Tarifa negociada por bono (COP enteros)
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
                      $
                    </span>
                    <input
                      className="w-full h-9 pl-7 pr-12 rounded-xl bg-[#F5F5F7] border border-slate-200 text-xs font-semibold tabular-nums text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                      id="merchant-rate-input"
                      inputMode="numeric"
                      onChange={(e) => setRateDraft(e.target.value)}
                      type="text"
                      value={rateDraft}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400">
                      COP
                    </span>
                  </div>
                  <button
                    className="inline-flex items-center gap-1 px-3.5 h-9 rounded-xl bg-[#111315] text-white text-xs font-medium hover:opacity-90 transition-opacity"
                    onClick={handleSaveRate}
                    type="button"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Guardar</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Saldo rodante actual:{' '}
                  <strong className="text-[#111315] tabular-nums">
                    {formatCop(selectedMerchant.currentBalanceCop)}
                  </strong>
                </p>
              </div>

              {/* Dual API Keys (Live + Sandbox) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#0F5132]" />
                    <span>Credenciales HMAC-SHA256</span>
                  </span>
                  <span className="text-[10px] text-slate-400">Secret en GCP KMS</span>
                </div>

                {/* Live Key Box */}
                <div className="rounded-2xl bg-[#FAFAFB] border border-slate-200/80 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0F5132]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0F5132]" />
                      <span>Producción (sta_live_)</span>
                    </span>
                    <button
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111315] hover:text-[#0F5132]"
                      onClick={() => rotateApiKey(selectedMerchant.id, false)}
                      type="button"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Rotar llave</span>
                    </button>
                  </div>
                  {selectedKeys.live ? (
                    <div className="flex items-center justify-between gap-2 bg-white rounded-xl px-2.5 py-1.5 border border-slate-200/70">
                      <code className="text-[11px] font-mono text-[#111315] truncate">
                        {selectedKeys.live.apiKey}
                      </code>
                      <button
                        aria-label="Copiar llave Live"
                        className="p-1 text-slate-500 hover:text-[#111315]"
                        onClick={() =>
                          handleCopyKey(selectedKeys.live!.id, selectedKeys.live!.apiKey)
                        }
                        type="button"
                      >
                        {copiedKeyId === selectedKeys.live.id ? (
                          <Check className="w-3.5 h-3.5 text-[#0F5132]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">Sin llave Live generada</p>
                  )}
                </div>

                {/* Sandbox Key Box */}
                <div className="rounded-2xl bg-amber-50/60 border border-amber-200/70 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                      <span>Sandbox (sta_test_)</span>
                    </span>
                    <button
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-950 hover:underline"
                      onClick={() => rotateApiKey(selectedMerchant.id, true)}
                      type="button"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Rotar llave</span>
                    </button>
                  </div>
                  {selectedKeys.sandbox ? (
                    <div className="flex items-center justify-between gap-2 bg-white rounded-xl px-2.5 py-1.5 border border-amber-200/70">
                      <code className="text-[11px] font-mono text-[#111315] truncate">
                        {selectedKeys.sandbox.apiKey}
                      </code>
                      <button
                        aria-label="Copiar llave Sandbox"
                        className="p-1 text-slate-500 hover:text-[#111315]"
                        onClick={() =>
                          handleCopyKey(selectedKeys.sandbox!.id, selectedKeys.sandbox!.apiKey)
                        }
                        type="button"
                      >
                        {copiedKeyId === selectedKeys.sandbox.id ? (
                          <Check className="w-3.5 h-3.5 text-[#0F5132]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-amber-800/80">Sin llave Sandbox generada</p>
                  )}
                </div>
              </div>

              {/* Webhook Config */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label
                  className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5"
                  htmlFor="merchant-webhook-input"
                >
                  <Webhook className="w-3.5 h-3.5 text-[#0F5132]" />
                  <span>Webhook de notificación (opcional)</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    className="flex-1 h-9 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200 text-xs font-mono text-[#111315] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F5132]"
                    id="merchant-webhook-input"
                    onChange={(e) => setWebhookDraft(e.target.value)}
                    placeholder="https://tienda.co/webhooks/treetokens"
                    type="url"
                    value={webhookDraft}
                  />
                  <button
                    className="px-3 h-9 rounded-xl bg-[#EAF6EF] text-[#0F5132] text-xs font-semibold hover:bg-[#D5EFE0] transition-colors"
                    onClick={handleSaveWebhook}
                    type="button"
                  >
                    Aplicar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
