'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  MailCheck,
  MailX,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { DashboardShell } from '@/components/DashboardShell';
import { downloadCsv, formatCop } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';
import type { Compensation, CompensationStatus } from '@/lib/types';

type StatusFilter = 'ALL' | CompensationStatus;

function renderStatusPill(status: CompensationStatus) {
  switch (status) {
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF6EF] text-[#0F5132] text-[11px] font-semibold">
          <CheckCircle2 className="w-3 h-3" />
          <span>Completada</span>
        </span>
      );
    case 'PROCESSING':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 text-[11px] font-semibold">
          <RefreshCw className="w-3 h-3" />
          <span>Procesando</span>
        </span>
      );
    case 'PENDING':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
          <Clock className="w-3 h-3" />
          <span>Pendiente</span>
        </span>
      );
    case 'FAILED':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[11px] font-semibold">
          <AlertTriangle className="w-3 h-3" />
          <span>Fallida (DLQ)</span>
        </span>
      );
  }
}

export default function CompensacionesPage() {
  const {
    environment,
    filteredCompensations,
    setActiveCertificateOrderId,
    pushToast,
  } = useTreetokensStore();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    filteredCompensations[0]?.id ?? '',
  );

  const visibleRows = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return filteredCompensations.filter((cmp) => {
      if (statusFilter !== 'ALL' && cmp.status !== statusFilter) return false;
      if (query.length === 0) return true;
      return (
        cmp.externalOrderId.toLowerCase().includes(query) ||
        cmp.merchantName.toLowerCase().includes(query) ||
        cmp.customerEmail.toLowerCase().includes(query) ||
        `${cmp.customerFirstName} ${cmp.customerLastName}`.toLowerCase().includes(query) ||
        (cmp.climatetradeTxId?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [filteredCompensations, searchTerm, statusFilter]);

  const selectedOrder: Compensation | null = useMemo(
    () =>
      visibleRows.find((c) => c.id === selectedOrderId) ??
      visibleRows[0] ??
      filteredCompensations[0] ??
      null,
    [filteredCompensations, selectedOrderId, visibleRows],
  );

  const handleExportCsv = () => {
    const headers = [
      'Orden Externa',
      'Comercio',
      'Comprador',
      'Correo',
      'Bonos',
      'Costo Comercio COP',
      'kg CO2e',
      'Estado',
      'TX ClimateTrade',
      'Entorno',
    ];
    const rows = visibleRows.map((c) => [
      c.externalOrderId,
      c.merchantName,
      `${c.customerFirstName} ${c.customerLastName}`,
      c.customerEmail,
      c.bonosQuantity,
      c.costMerchantCop,
      c.kgCo2Offset ?? 0,
      c.status,
      c.climatetradeTxId ?? '',
      c.isTest ? 'SANDBOX' : 'PRODUCTION',
    ]);
    downloadCsv(
      `treetokens-compensaciones-${environment.toLowerCase()}.csv`,
      headers,
      rows,
    );
    pushToast(`Exportadas ${visibleRows.length} compensaciones en CSV`, 'info');
  };

  return (
    <DashboardShell>
      <div className="max-w-[1360px] mx-auto space-y-4">
        {/* Heading */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-[22px] font-bold tracking-tight text-[#111315]">
              Compensaciones y Certificados
            </h1>
            <p className="text-xs text-[#5A655D] mt-0.5">
              Trazabilidad punta a punta: Checkout → ClimateTrade API → Certificado PDF → Brevo.
            </p>
          </div>
          <button
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-slate-200/80 shadow-pill text-xs font-semibold text-[#111315] hover:bg-slate-50 transition-colors"
            onClick={handleExportCsv}
            type="button"
          >
            <Download className="w-3.5 h-3.5 text-[#0F5132]" />
            <span>Exportar CSV ({visibleRows.length})</span>
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-full bg-[#E8E8EC] flex-wrap">
            {(
              [
                { id: 'ALL', label: `Todas (${filteredCompensations.length})` },
                {
                  id: 'COMPLETED',
                  label: `Completadas (${
                    filteredCompensations.filter((c) => c.status === 'COMPLETED').length
                  })`,
                },
                {
                  id: 'PROCESSING',
                  label: `En proceso (${
                    filteredCompensations.filter((c) => c.status === 'PROCESSING').length
                  })`,
                },
                {
                  id: 'PENDING',
                  label: `Pendientes (${
                    filteredCompensations.filter((c) => c.status === 'PENDING').length
                  })`,
                },
                {
                  id: 'FAILED',
                  label: `Fallidas (${
                    filteredCompensations.filter((c) => c.status === 'FAILED').length
                  })`,
                },
              ] as const
            ).map((tab) => (
              <button
                className={`px-3 py-1 rounded-full text-xs transition-all ${
                  statusFilter === tab.id
                    ? 'bg-white text-[#111315] font-semibold shadow-pill'
                    : 'text-[#404942] font-medium hover:text-[#111315]'
                }`}
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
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
              placeholder="Buscar orden, correo o TX..."
              type="text"
              value={searchTerm}
            />
          </div>
        </div>

        {/* 12-Col Master/Detail Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Table */}
          <div className="xl:col-span-8 bg-white rounded-[20px] border border-slate-200/70 shadow-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse studio-table">
                <thead>
                  <tr className="bg-[#FAFAFB] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3.5">Orden / Comercio</th>
                    <th className="py-2.5 px-3">Comprador</th>
                    <th className="py-2.5 px-3 text-right">Bonos / kg CO₂e</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-3 text-center">Certificado</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {visibleRows.map((cmp) => {
                    const isSelected = selectedOrder?.id === cmp.id;
                    return (
                      <tr
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#EAF6EF]/60' : 'hover:bg-[#FAFAFC]'
                        }`}
                        key={cmp.id}
                        onClick={() => setSelectedOrderId(cmp.id)}
                      >
                        <td className="py-2.5 px-3.5">
                          <p className="font-mono text-[11px] font-semibold text-[#111315]">
                            {cmp.externalOrderId}
                          </p>
                          <p className="text-[11px] text-[#5A655D]">
                            {cmp.merchantName} · {cmp.displayTime}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-medium text-[#111315]">
                            {cmp.customerFirstName} {cmp.customerLastName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate max-w-[165px]">
                            {cmp.customerEmail}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          <p className="font-semibold text-[#111315]">
                            {cmp.bonosQuantity} {cmp.bonosQuantity === 1 ? 'bono' : 'bonos'} ·{' '}
                            {formatCop(cmp.costMerchantCop, false)}
                          </p>
                          <p className="text-[11px] text-[#5A655D]">
                            {cmp.kgCo2Offset !== null ? `${cmp.kgCo2Offset} kg CO₂e` : 'Por calcular'}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {renderStatusPill(cmp.status)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {cmp.certificateUrl ? (
                            <button
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EAF6EF] text-[#0F5132] text-[11px] font-semibold hover:bg-[#D5EFE0] transition-colors"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveCertificateOrderId(cmp.id);
                              }}
                              type="button"
                            >
                              <FileCheck2 className="w-3.5 h-3.5" />
                              <span>Ver PDF</span>
                            </button>
                          ) : cmp.status === 'FAILED' ? (
                            <Link
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFE4E6] text-[#881337] text-[11px] font-semibold"
                              href="/contingencia"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <MailX className="w-3.5 h-3.5" />
                              <span>Ir a DLQ</span>
                            </Link>
                          ) : (
                            <span className="text-[11px] text-slate-400">En curso</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {visibleRows.length === 0 && (
                    <tr>
                      <td className="py-8 text-center text-xs text-slate-500" colSpan={5}>
                        No hay compensaciones que coincidan con el filtro seleccionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Audit Inspector */}
          {selectedOrder && (
            <div className="xl:col-span-4 bg-white rounded-[20px] border border-slate-200/70 shadow-card p-5 space-y-4">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <p className="font-mono text-xs font-bold text-[#111315]">
                    {selectedOrder.externalOrderId}
                  </p>
                  <p className="text-[11px] text-[#5A655D] mt-0.5">
                    {selectedOrder.merchantName} · {selectedOrder.displayTime}
                  </p>
                </div>
                {renderStatusPill(selectedOrder.status)}
              </div>

              {/* Quick Trace Summary */}
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-[#FAFAFB] border border-slate-200/70 p-3">
                  <p className="text-[10px] font-semibold uppercase text-slate-500">
                    Costo comercio
                  </p>
                  <p className="font-headline font-bold text-sm text-[#111315] tabular-nums mt-0.5">
                    {formatCop(selectedOrder.costMerchantCop)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#FAFAFB] border border-slate-200/70 p-3">
                  <p className="text-[10px] font-semibold uppercase text-slate-500">
                    Latencia ingesta
                  </p>
                  <p className="font-headline font-bold text-sm text-[#0F5132] tabular-nums mt-0.5">
                    {selectedOrder.ingestLatencyMs} ms
                  </p>
                </div>
              </div>

              {/* ClimateTrade & Brevo Trace */}
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Proyecto</span>
                  <span className="font-medium text-[#111315] text-right truncate max-w-[200px]">
                    {selectedOrder.projectName}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">TX ClimateTrade</span>
                  <span className="font-mono text-[11px] font-semibold text-[#111315]">
                    {selectedOrder.climatetradeTxId ?? 'Pendiente'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Tasa FX aplicada</span>
                  <span className="font-mono text-[11px] text-[#111315] tabular-nums">
                    {selectedOrder.fxRate !== null
                      ? `$${selectedOrder.fxRate} COP/USD`
                      : 'Pendiente'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Correo Brevo</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#0F5132]">
                    {selectedOrder.emailStatus === 'SENT' ? (
                      <>
                        <MailCheck className="w-3.5 h-3.5" />
                        <span>Entregado ({selectedOrder.certificateLanguage.toUpperCase()})</span>
                      </>
                    ) : selectedOrder.emailStatus === 'FAILED' ? (
                      <span className="text-rose-700">Fallido</span>
                    ) : (
                      <span className="text-slate-500">En cola</span>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-slate-500">Privacidad (Habeas Data)</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F5132]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Sin ítems de carrito</span>
                  </span>
                </div>
              </div>

              {selectedOrder.certificateUrl && (
                <button
                  className="w-full h-9 rounded-full bg-[#111315] text-white text-xs font-medium flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                  onClick={() => setActiveCertificateOrderId(selectedOrder.id)}
                  type="button"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>Abrir certificado ClimateTrade PDF</span>
                </button>
              )}

              {/* Raw JSON Request Payload */}
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Payload de ingesta (HMAC verificado)
                </p>
                <pre className="rounded-xl bg-[#18181B] text-emerald-200 p-3 text-[10px] font-mono overflow-x-auto leading-relaxed">
                  {JSON.stringify(selectedOrder.requestPayload, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
