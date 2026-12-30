'use client';

import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Printer,
  ShieldCheck,
  Trees,
  X,
} from 'lucide-react';
import { copyTextToClipboard, formatCop, formatTons } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';
import { BrandLogo } from './BrandLogo';

export function CertificatePreviewModal() {
  const {
    activeCertificateOrderId,
    setActiveCertificateOrderId,
    compensations,
    pushToast,
  } = useTreetokensStore();

  const [copiedHash, setCopiedHash] = useState<boolean>(false);

  if (!activeCertificateOrderId) {
    return null;
  }

  const order = compensations.find(
    (c) => c.externalOrderId === activeCertificateOrderId || c.id === activeCertificateOrderId,
  );

  if (!order) {
    return null;
  }

  const kgCo2 = order.kgCo2Offset ?? order.bonosQuantity * 10;
  const tonsCo2 = kgCo2 / 1000;
  const txId = order.climatetradeTxId ?? 'CT-90482';
  const txHash =
    order.climatetradeTxHash ?? '0x7f3a8b21c4d90e1f56a3b2c8d1e4f7a90b2c9e12';

  const handleCopyHash = async () => {
    await copyTextToClipboard(txHash);
    setCopiedHash(true);
    pushToast('Hash blockchain copiado al portapapeles', 'info');
    window.setTimeout(() => setCopiedHash(false), 1600);
  };

  const handleDownloadSimulatedPdf = () => {
    const content = [
      'CERTIFICADO OFICIAL DE COMPENSACIÓN DE CARBONO',
      'Saving The Amazon powered by ClimateTrade',
      '======================================================',
      `Orden: ${order.externalOrderId}`,
      `Transacción ClimateTrade: ${txId}`,
      `Beneficiario: ${order.customerFirstName} ${order.customerLastName} (${order.customerEmail})`,
      `Comercio Aliado: ${order.merchantName}`,
      `Proyecto: ${order.projectName}`,
      `Mitigación Verificada: ${kgCo2} kg CO2 (${formatTons(tonsCo2)} tCO2e) · ${order.bonosQuantity} bono(s)`,
      `Aporte: ${formatCop(order.amountCustomerCop)}`,
      `Hash Polygon PoS: ${txHash}`,
      `Idioma del Certificado: ${order.certificateLanguage.toUpperCase()}`,
      `Entorno: ${order.isTest ? 'SANDBOX (Simulación)' : 'PRODUCCIÓN VERIFICADA'}`,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Certificado-${order.externalOrderId}-${txId}.txt`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast(`Certificado ${txId} descargado`);
  };

  return (
    <div
      aria-modal="true"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
      onClick={() => setActiveCertificateOrderId(null)}
      role="dialog"
    >
      <div
        className="w-full max-w-[680px] rounded-[24px] bg-white shadow-modal overflow-hidden border border-slate-200/80"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="px-6 py-4 bg-[#F5F5F7] border-b border-slate-200/70 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EAF6EF] text-[#0F5132] text-[11px] font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              Certificado Oficial Verificado
            </span>
            <span className="font-mono text-xs text-slate-600">{txId}</span>
            {order.isTest && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold">
                SANDBOX
              </span>
            )}
          </div>
          <button
            aria-label="Cerrar vista previa"
            className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors"
            onClick={() => setActiveCertificateOrderId(null)}
            type="button"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Certificate Canvas */}
        <div className="p-6 bg-white">
          <div className="relative rounded-[20px] border border-[#CFE9D5] bg-gradient-to-br from-[#EAF6EF]/80 via-white to-[#F5F5F7] p-6 overflow-hidden">
            <div className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 rounded-full bg-[#0F5132]/10 blur-3xl" />

            {/* Brand Co-Header */}
            <div className="relative flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/70">
              <div className="flex items-center gap-2.5">
                <BrandLogo size="md" />
                <div>
                  <p className="font-headline text-sm font-semibold text-[#111315] leading-tight">
                    Saving The Amazon
                  </p>
                  <p className="text-[11px] text-[#0F5132] font-medium">
                    powered by ClimateTrade
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Registro Blockchain
                </p>
                <p className="font-mono text-xs font-semibold text-[#111315]">
                  Polygon PoS · {txId}
                </p>
              </div>
            </div>

            {/* Beneficiary & Mitigation */}
            <div className="relative my-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="text-[11px] uppercase tracking-[0.12em] font-semibold text-[#0F5132]">
                  Certificado de Compensación de Huella de Carbono
                </p>
                <h3 className="font-headline text-2xl font-bold tracking-tight text-[#111315] mt-1">
                  {order.customerFirstName} {order.customerLastName}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  A través de compra verificada en{' '}
                  <span className="font-semibold text-[#111315]">{order.merchantName}</span> ·
                  Orden <span className="font-mono">{order.externalOrderId}</span>
                </p>
              </div>

              <div className="rounded-2xl bg-[#0F5132] text-white px-4 py-3 text-right shrink-0 shadow-sm">
                <p className="text-[10px] uppercase tracking-wider text-emerald-200">
                  CO2 Mitigado
                </p>
                <p className="font-headline text-xl font-bold tabular-nums leading-tight mt-0.5">
                  {kgCo2} kg CO2
                </p>
                <p className="text-[11px] text-emerald-100/90 tabular-nums">
                  {formatTons(tonsCo2)} tCO2e · {order.bonosQuantity}{' '}
                  {order.bonosQuantity === 1 ? 'bono' : 'bonos'}
                </p>
              </div>
            </div>

            {/* Project Details Grid */}
            <div className="relative grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-xl bg-white/90 border border-slate-200/70 p-3">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Proyecto Amazónico
                </span>
                <p className="text-xs font-semibold text-[#111315] mt-1 flex items-start gap-1.5">
                  <Trees className="w-3.5 h-3.5 text-[#0F5132] shrink-0 mt-0.5" />
                  <span>{order.projectName}</span>
                </p>
              </div>
              <div className="rounded-xl bg-white/90 border border-slate-200/70 p-3">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Fecha de Emisión
                </span>
                <p className="font-mono text-xs font-semibold text-[#111315] mt-1">
                  {order.displayTime} UTC
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Idioma: {order.certificateLanguage.toUpperCase()}
                </p>
              </div>
              <div className="rounded-xl bg-white/90 border border-slate-200/70 p-3">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Aporte Verificado
                </span>
                <p className="font-mono text-xs font-semibold text-[#111315] mt-1 tabular-nums">
                  {formatCop(order.amountCustomerCop)}
                </p>
                <p className="text-[11px] text-[#0F5132] font-medium mt-0.5">
                  Correo Brevo: {order.emailStatus === 'SENT' ? 'Entregado' : 'Pendiente'}
                </p>
              </div>
            </div>

            {/* Hash footer */}
            <div className="relative mt-4 pt-3 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                  Traza Criptográfica (Hash Blockchain)
                </p>
                <p className="font-mono text-[11px] text-slate-700 truncate max-w-[440px]">
                  {txHash}
                </p>
              </div>
              <button
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                onClick={handleCopyHash}
                type="button"
              >
                {copiedHash ? (
                  <>
                    <Check className="w-3 h-3 text-[#0F5132]" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copiar hash</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-[#F5F5F7] border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
            <ExternalLink className="w-3.5 h-3.5 text-[#0F5132]" />
            <span>{order.certificateUrl ?? 'Emisión directa vía ClimateTrade API v1'}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-slate-200 text-xs font-medium text-[#111315] hover:bg-slate-50 transition-colors"
              onClick={() => window.print()}
              type="button"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir</span>
            </button>
            <button
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0F5132] text-white text-xs font-semibold hover:opacity-95 transition-opacity shadow-sm"
              onClick={handleDownloadSimulatedPdf}
              type="button"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar Certificado</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
