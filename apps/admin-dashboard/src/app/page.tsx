'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileCheck2,
  Mail,
  MailCheck,
  MailX,
  RefreshCw,
  ShieldCheck,
  Store,
  TrendingUp,
} from 'lucide-react';
import { DashboardShell } from '@/components/DashboardShell';
import { formatCop, formatInt, formatTons } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';
import type { Compensation, Merchant } from '@/lib/types';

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

function renderStatusBadge(status: Compensation['status']) {
  switch (status) {
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF6EF] text-[#0F5132] text-[11px] font-semibold">
          <CheckCircle2 className="w-3 h-3" />
          <span>Certificado</span>
        </span>
      );
    case 'PROCESSING':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 text-[11px] font-semibold">
          <RefreshCw className="w-3 h-3" />
          <span>En proceso</span>
        </span>
      );
    case 'PENDING':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
          <Clock className="w-3 h-3" />
          <span>En cola</span>
        </span>
      );
    case 'FAILED':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[11px] font-semibold">
          <AlertTriangle className="w-3 h-3" />
          <span>En DLQ</span>
        </span>
      );
  }
}

export default function ResumenPage() {
  const {
    environment,
    period,
    merchants,
    filteredCompensations,
    unresolvedDlqCount,
    setActiveCertificateOrderId,
  } = useTreetokensStore();

  const stats = useMemo(() => {
    const activeMerchants = merchants.filter((m) => m.status === 'ACTIVE');
    const suspendedMerchants = merchants.filter((m) => m.status === 'SUSPENDED');
    const totalDebtCop = merchants.reduce((acc, m) => acc + Math.max(0, m.currentBalanceCop), 0);
    const totalMonthlyBonos =
      environment === 'PRODUCTION'
        ? merchants.reduce((acc, m) => acc + m.monthlyBonosCount, 0)
        : filteredCompensations.reduce((acc, c) => acc + c.bonosQuantity, 0);

    const totalKgCo2 =
      environment === 'PRODUCTION'
        ? 42650 + filteredCompensations.reduce((acc, c) => acc + (c.kgCo2Offset ?? 0), 0) * 0
        : filteredCompensations.reduce((acc, c) => acc + (c.kgCo2Offset ?? 0), 0);
    const totalTonsCo2 = totalKgCo2 / 1000;

    const avgLatencyMs =
      filteredCompensations.length > 0
        ? Math.round(
            filteredCompensations.reduce((acc, c) => acc + c.ingestLatencyMs, 0) /
              filteredCompensations.length,
          )
        : 42;

    const completedCount = filteredCompensations.filter((c) => c.status === 'COMPLETED').length;
    const successRate =
      filteredCompensations.length > 0
        ? Math.round((completedCount / filteredCompensations.length) * 1000) / 10
        : 100;

    return {
      activeCount: activeMerchants.length,
      suspendedCount: suspendedMerchants.length,
      totalDebtCop,
      totalMonthlyBonos,
      totalTonsCo2,
      avgLatencyMs,
      successRate,
    };
  }, [environment, filteredCompensations, merchants]);

  const recentCompensations = useMemo(
    () => filteredCompensations.slice(0, 6),
    [filteredCompensations],
  );

  const topMerchants = useMemo(
    () => [...merchants].sort((a, b) => b.currentBalanceCop - a.currentBalanceCop).slice(0, 5),
    [merchants],
  );

  return (
    <DashboardShell>
      <div className="max-w-[1360px] mx-auto space-y-4">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="font-headline text-[22px] font-bold tracking-tight text-[#111315]">
              Resumen Operativo
            </h1>
            <p className="text-xs text-[#5A655D] mt-0.5">
              Corte {period} · Compensación verificada en bonos de carbono ·{' '}
              {environment === 'PRODUCTION' ? 'Producción en vivo' : 'Modo Sandbox (pruebas)'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white shadow-pill border border-slate-200/70 text-[#404942]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0F5132]" />
              <span>ClimateTrade API conectada</span>
            </span>
          </div>
        </div>

        {/* Hero Asymmetric Bento Row (12 cols: 7 Mint Hero + 5 Rolling Debt Card) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Hero Mint Card */}
          <div className="lg:col-span-7 bg-[#EAF6EF] rounded-[20px] p-5 border border-[#CFE9D5]/80 shadow-card flex flex-col justify-between">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#D1F2DE] text-[#0F5132] text-[11px] font-semibold">
                  <TrendingUp className="w-3 h-3" />
                  <span>
                    {environment === 'PRODUCTION'
                      ? '+18,4% vs. mes anterior'
                      : 'Tráfico simulado · sin cobro real'}
                  </span>
                </span>
                <p className="text-xs font-medium text-[#354C3D] mt-3">
                  Bonos de carbono compensados ({period})
                </p>
                <div className="flex items-baseline gap-2.5 mt-1">
                  <span className="font-headline text-[38px] leading-none font-bold tracking-tight text-[#092013] tabular-nums">
                    {formatInt(stats.totalMonthlyBonos)}
                  </span>
                  <span className="text-sm font-semibold text-[#0F5132]">bonos</span>
                </div>
              </div>

              <div className="bg-white/85 backdrop-blur-sm rounded-2xl px-3.5 py-2.5 border border-[#CFE9D5] text-right shrink-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#354C3D]">
                  Huella compensada
                </p>
                <p className="font-headline text-lg font-bold text-[#0F5132] tabular-nums mt-0.5">
                  {formatTons(stats.totalTonsCo2)} tCO₂e
                </p>
                <p className="text-[10px] text-[#354C3D]">Vaupés · Amazonía Viva</p>
              </div>
            </div>

            {/* Sparkline + Mini Footer */}
            <div className="mt-4 pt-3 border-t border-[#CFE9D5]/80 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4 text-xs text-[#354C3D]">
                <span>
                  <strong className="text-[#092013] tabular-nums">{stats.activeCount}</strong>{' '}
                  comercios activos
                </span>
                <span>
                  <strong className="text-[#092013] tabular-nums">{stats.successRate}%</strong>{' '}
                  certificados emitidos
                </span>
              </div>
              <Link
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5132] hover:underline"
                href="/compensaciones"
              >
                <span>Ver compensaciones</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Rolling Debt Summary Card */}
          <div className="lg:col-span-5 bg-white rounded-[20px] p-5 border border-slate-200/70 shadow-card flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#404942]">
                  Cartera postpago por cobrar
                </p>
                <span className="px-2 py-0.5 rounded-full bg-[#F3F3F5] text-[10px] font-semibold text-[#404942]">
                  Saldo rodante COP
                </span>
              </div>
              <p className="font-headline text-[34px] leading-tight font-bold tracking-tight text-[#111315] tabular-nums mt-2">
                {formatCop(stats.totalDebtCop)}
              </p>
              <p className="text-xs text-[#5A655D] mt-1">
                Facturación mensual postpago acumulada sin cortes automáticos.
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <div className="text-xs text-[#5A655D]">
                {stats.suspendedCount > 0 ? (
                  <span className="text-rose-700 font-medium">
                    {stats.suspendedCount} comercio suspendido manualmente
                  </span>
                ) : (
                  <span>Todos los comercios operando</span>
                )}
              </div>
              <Link
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#111315] text-white text-xs font-medium hover:opacity-90 transition-opacity"
                href="/facturacion"
              >
                <span>Registrar pago</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </section>

        {/* 4 Compact Operational KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Link
            className="bg-white rounded-[20px] p-4 border border-slate-200/70 shadow-card hover:border-slate-300 transition-colors"
            href="/comercios"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#5A655D]">Comercios aliados</span>
              <Store className="w-4 h-4 text-[#0F5132]" />
            </div>
            <p className="font-headline text-2xl font-bold text-[#111315] tabular-nums mt-1.5">
              {stats.activeCount} / {merchants.length}
            </p>
            <p className="text-[11px] text-[#5A655D] mt-0.5">
              {stats.suspendedCount} suspendido manualmente
            </p>
          </Link>

          <div className="bg-white rounded-[20px] p-4 border border-slate-200/70 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#5A655D]">Latencia API ingesta</span>
              <Clock className="w-4 h-4 text-[#0F5132]" />
            </div>
            <p className="font-headline text-2xl font-bold text-[#111315] tabular-nums mt-1.5">
              {stats.avgLatencyMs} ms
            </p>
            <p className="text-[11px] text-[#0F5132] font-medium mt-0.5">
              SLA objetivo &lt; 250 ms p99
            </p>
          </div>

          <Link
            className="bg-white rounded-[20px] p-4 border border-slate-200/70 shadow-card hover:border-slate-300 transition-colors"
            href="/compensaciones"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#5A655D]">Certificados emitidos</span>
              <FileCheck2 className="w-4 h-4 text-[#0F5132]" />
            </div>
            <p className="font-headline text-2xl font-bold text-[#111315] tabular-nums mt-1.5">
              {filteredCompensations.filter((c) => c.certificateUrl !== null).length}
            </p>
            <p className="text-[11px] text-[#5A655D] mt-0.5">
              Envío por correo Brevo trazado
            </p>
          </Link>

          <Link
            className={`rounded-[20px] p-4 border shadow-card transition-colors ${
              unresolvedDlqCount > 0
                ? 'bg-[#FFF5F6] border-[#FECDD3] hover:border-rose-300'
                : 'bg-white border-slate-200/70 hover:border-slate-300'
            }`}
            href="/contingencia"
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-[11px] font-semibold ${
                  unresolvedDlqCount > 0 ? 'text-[#881337]' : 'text-[#5A655D]'
                }`}
              >
                Cola DLQ pendiente
              </span>
              <AlertTriangle
                className={`w-4 h-4 ${
                  unresolvedDlqCount > 0 ? 'text-[#BA1A1A]' : 'text-[#0F5132]'
                }`}
              />
            </div>
            <p
              className={`font-headline text-2xl font-bold tabular-nums mt-1.5 ${
                unresolvedDlqCount > 0 ? 'text-[#881337]' : 'text-[#0F5132]'
              }`}
            >
              {unresolvedDlqCount}
            </p>
            <p
              className={`text-[11px] mt-0.5 ${
                unresolvedDlqCount > 0 ? 'text-[#9F1239] font-medium' : 'text-[#5A655D]'
              }`}
            >
              {unresolvedDlqCount > 0
                ? 'Requiere reintento manual →'
                : 'Sin incidentes activos'}
            </p>
          </Link>
        </section>

        {/* Bottom 12-Col Grid: Recent Compensations Table (8 cols) + Top Merchants (4 cols) */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Recent Compensations Table */}
          <div className="xl:col-span-8 bg-white rounded-[20px] border border-slate-200/70 shadow-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/70 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-headline text-sm font-semibold text-[#111315]">
                  Compensaciones recientes
                </h2>
                <p className="text-[11px] text-[#5A655D]">
                  Haz clic en el certificado para inspeccionar el PDF de ClimateTrade.
                </p>
              </div>
              <Link
                className="text-xs font-semibold text-[#0F5132] hover:underline shrink-0"
                href="/compensaciones"
              >
                Ver todas ({filteredCompensations.length})
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse studio-table">
                <thead>
                  <tr className="bg-[#FAFAFB] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3.5">Orden / Comercio</th>
                    <th className="py-2.5 px-3">Comprador</th>
                    <th className="py-2.5 px-3 text-right">Bonos / COP</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-3 text-center">Cert.</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {recentCompensations.map((cmp) => (
                    <tr className="hover:bg-[#FAFAFC] transition-colors" key={cmp.id}>
                      <td className="py-2.5 px-3.5">
                        <p className="font-mono text-[11px] font-semibold text-[#111315]">
                          {cmp.externalOrderId}
                        </p>
                        <p className="text-[11px] text-[#5A655D]">{cmp.merchantName}</p>
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-[#111315]">
                          {cmp.customerFirstName} {cmp.customerLastName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate max-w-[170px]">
                          {cmp.customerEmail}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <p className="font-semibold text-[#111315]">
                          {formatCop(cmp.costMerchantCop, false)}
                        </p>
                        <p className="text-[11px] text-[#5A655D]">
                          {cmp.bonosQuantity} {cmp.bonosQuantity === 1 ? 'bono' : 'bonos'}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {renderStatusBadge(cmp.status)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {cmp.certificateUrl ? (
                          <button
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EAF6EF] text-[#0F5132] text-[11px] font-semibold hover:bg-[#D8EFE2] transition-colors"
                            onClick={() => setActiveCertificateOrderId(cmp.id)}
                            title="Previsualizar certificado PDF"
                            type="button"
                          >
                            <MailCheck className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                        ) : cmp.emailStatus === 'FAILED' ? (
                          <Link
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFE4E6] text-[#881337] text-[11px] font-semibold"
                            href="/contingencia"
                            title="Ver error en DLQ"
                          >
                            <MailX className="w-3.5 h-3.5" />
                            <span>DLQ</span>
                          </Link>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Mail className="w-3.5 h-3.5" />
                            <span>—</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {recentCompensations.length === 0 && (
                    <tr>
                      <td className="py-8 text-center text-xs text-slate-500" colSpan={5}>
                        No hay compensaciones registradas en este entorno.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Top Merchants Rolling Balance Ranking */}
          <div className="xl:col-span-4 bg-white rounded-[20px] border border-slate-200/70 shadow-card overflow-hidden flex flex-col justify-between">
            <div>
              <div className="px-5 py-3.5 border-b border-slate-200/70 flex items-center justify-between">
                <h2 className="font-headline text-sm font-semibold text-[#111315]">
                  Comercios · Saldo rodante
                </h2>
                <Link
                  className="text-xs font-semibold text-[#0F5132] hover:underline"
                  href="/comercios"
                >
                  Gestionar
                </Link>
              </div>
              <div className="divide-y divide-slate-100">
                {topMerchants.map((merchant) => (
                  <Link
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#FAFAFC] transition-colors"
                    href="/comercios"
                    key={merchant.id}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-[11px] font-bold shrink-0 ${getAvatarToneClasses(
                          merchant.avatarTone,
                        )}`}
                      >
                        {merchant.initials}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#111315] truncate">
                          {merchant.name}
                        </p>
                        <p className="text-[11px] text-[#5A655D] tabular-nums">
                          {formatInt(merchant.monthlyBonosCount)} bonos ·{' '}
                          {formatCop(merchant.costPerOffsetCop, false)}/bono
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-bold text-[#111315] tabular-nums">
                        {formatCop(merchant.currentBalanceCop, false)}
                      </p>
                      <span
                        className={`inline-block text-[10px] font-semibold ${
                          merchant.status === 'ACTIVE' ? 'text-[#0F5132]' : 'text-rose-700'
                        }`}
                      >
                        {merchant.status === 'ACTIVE' ? 'Activo' : 'Suspendido'}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            <div className="px-5 py-3 bg-[#FAFAFB] border-t border-slate-200/70 flex items-center justify-between text-[11px] text-[#5A655D]">
              <span>Corte mensual postpago</span>
              <Link className="font-semibold text-[#111315] hover:underline" href="/facturacion">
                Ir a Facturación →
              </Link>
            </div>
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
