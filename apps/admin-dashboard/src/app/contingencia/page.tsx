'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckCheck,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { DashboardShell } from '@/components/DashboardShell';
import { formatCop } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';

type DlqFilter = 'PENDING' | 'RESOLVED' | 'ALL';

export default function ContingenciaPage() {
  const {
    dlqEvents,
    unresolvedDlqCount,
    retryDlqEvent,
    markDlqEventResolved,
    retryAllUnresolvedDlq,
  } = useTreetokensStore();

  const [filter, setFilter] = useState<DlqFilter>('PENDING');
  const [selectedEventId, setSelectedEventId] = useState<string>(dlqEvents[0]?.id ?? '');

  const visibleEvents = useMemo(() => {
    if (filter === 'PENDING') return dlqEvents.filter((ev) => !ev.isResolved);
    if (filter === 'RESOLVED') return dlqEvents.filter((ev) => ev.isResolved);
    return dlqEvents;
  }, [dlqEvents, filter]);

  const selectedEvent = useMemo(
    () =>
      visibleEvents.find((ev) => ev.id === selectedEventId) ??
      visibleEvents[0] ??
      dlqEvents[0] ??
      null,
    [dlqEvents, selectedEventId, visibleEvents],
  );

  const resolvedCount = dlqEvents.filter((ev) => ev.isResolved).length;

  return (
    <DashboardShell>
      <div className="max-w-[1360px] mx-auto space-y-4">
        {/* Heading */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-[22px] font-bold tracking-tight text-[#111315]">
              Contingencia y Cola de Errores (DLQ)
            </h1>
            <p className="text-xs text-[#5A655D] mt-0.5">
              Recuperación segura con protección anti-doble débito (
              <code className="font-mono text-[11px] bg-[#E8E8EC] px-1.5 py-0.5 rounded">
                uq_ledger_debit_per_order
              </code>
              ).
            </p>
          </div>

          {unresolvedDlqCount > 0 && (
            <button
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#111315] text-white text-xs font-semibold hover:opacity-90 transition-opacity shadow-sm"
              onClick={retryAllUnresolvedDlq}
              type="button"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reintentar todos ({unresolvedDlqCount})</span>
            </button>
          )}
        </div>

        {/* Status Banner */}
        {unresolvedDlqCount === 0 ? (
          <div className="rounded-[20px] bg-[#EAF6EF] border border-[#CFE9D5] p-5 flex items-center justify-between gap-4 shadow-card">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#0F5132] text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-headline text-sm font-bold text-[#092013]">
                  Cola DLQ limpia — 0 incidentes pendientes
                </h2>
                <p className="text-xs text-[#354C3D]">
                  Todas las órdenes fallidas fueron recuperadas o cerradas con trazabilidad completa.
                </p>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full bg-white text-[#0F5132] text-xs font-semibold shadow-pill">
              {resolvedCount} resueltos
            </span>
          </div>
        ) : (
          <div className="rounded-[20px] bg-[#FFF5F6] border border-[#FECDD3] p-4 flex flex-wrap items-center justify-between gap-3 shadow-card">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[#FFE4E6] text-[#BA1A1A] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-[#881337]">
                  {unresolvedDlqCount}{' '}
                  {unresolvedDlqCount === 1
                    ? 'orden requiere intervención operativa'
                    : 'órdenes requieren intervención operativa'}
                </p>
                <p className="text-[11px] text-[#9F1239]">
                  Al reintentar, el sistema emite el certificado, envía el correo y actualiza el
                  badge lateral automáticamente.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Filter Pills */}
        <div className="inline-flex items-center p-1 rounded-full bg-[#E8E8EC]">
          {(
            [
              { id: 'PENDING', label: `Pendientes (${unresolvedDlqCount})` },
              { id: 'RESOLVED', label: `Resueltos (${resolvedCount})` },
              { id: 'ALL', label: `Todos (${dlqEvents.length})` },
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

        {/* 12-Col Master/Detail Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Incident List */}
          <div className="xl:col-span-7 space-y-3">
            {visibleEvents.map((ev) => {
              const isSelected = selectedEvent?.id === ev.id;
              return (
                <div
                  className={`bg-white rounded-[20px] p-4 border shadow-card cursor-pointer transition-all ${
                    isSelected
                      ? 'border-[#0F5132] ring-1 ring-[#0F5132]/20'
                      : 'border-slate-200/70 hover:border-slate-300'
                  }`}
                  key={ev.id}
                  onClick={() => setSelectedEventId(ev.id)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-[#111315]">
                          {ev.orderId}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] font-mono text-[10px] font-semibold">
                          {ev.errorCode}
                        </span>
                        {ev.isResolved && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF6EF] text-[#0F5132] text-[10px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Resuelto</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-[#111315] mt-1.5">{ev.errorTitle}</p>
                      <p className="text-[11px] text-[#5A655D] mt-0.5">{ev.errorSummary}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-bold text-[#111315] tabular-nums">
                        {formatCop(ev.amountCop, false)}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {ev.bonosQuantity} {ev.bonosQuantity === 1 ? 'bono' : 'bonos'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500">
                      {ev.merchantName} · {ev.customerName} · Intentos {ev.retryCount}/{ev.maxRetries}{' '}
                      ({ev.lastAttemptAgo})
                    </span>

                    {!ev.isResolved && (
                      <div className="flex items-center gap-2">
                        <button
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#111315] text-white text-[11px] font-semibold hover:opacity-90 transition-opacity"
                          onClick={(e) => {
                            e.stopPropagation();
                            retryDlqEvent(ev.id);
                          }}
                          type="button"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Reintentar</span>
                        </button>
                        <button
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F3F3F5] text-[#404942] text-[11px] font-semibold hover:bg-[#E8E8EC] transition-colors"
                          onClick={(e) => {
                            e.stopPropagation();
                            markDlqEventResolved(ev.id);
                          }}
                          type="button"
                        >
                          <CheckCheck className="w-3 h-3" />
                          <span>Cerrar</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {visibleEvents.length === 0 && (
              <div className="bg-white rounded-[20px] border border-slate-200/70 p-8 text-center text-xs text-slate-500">
                No hay eventos en esta vista.
              </div>
            )}
          </div>

          {/* Right Technical Inspector */}
          {selectedEvent && (
            <div className="xl:col-span-5 bg-white rounded-[20px] border border-slate-200/70 shadow-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-[#0F5132]" />
                  <h2 className="font-headline text-sm font-bold text-[#111315]">
                    Diagnóstico técnico · {selectedEvent.orderId}
                  </h2>
                </div>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#F3F3F5] text-slate-600">
                  {selectedEvent.errorStep}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Comercio</span>
                  <span className="font-semibold text-[#111315]">{selectedEvent.merchantName}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Comprador</span>
                  <span className="font-medium text-[#111315]">{selectedEvent.customerName}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Correo destino</span>
                  <span className="font-mono text-[11px] text-[#111315]">
                    {selectedEvent.customerEmail}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Estado auditoría</span>
                  <span className="font-semibold text-[#0F5132]">
                    {selectedEvent.isResolved
                      ? `Resuelto por ${selectedEvent.resolvedByName ?? 'STA'}`
                      : 'Esperando reintento operativo'}
                  </span>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Payload preservado en dlq_events
                </p>
                <pre className="rounded-xl bg-[#18181B] text-amber-200 p-3 text-[10px] font-mono overflow-x-auto leading-relaxed">
                  {JSON.stringify(selectedEvent.payloadRaw, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
