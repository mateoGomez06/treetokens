'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Lock,
  ReceiptText,
  Wallet,
} from 'lucide-react';
import { DashboardShell } from '@/components/DashboardShell';
import { downloadCsv, formatCop, parseCopInput } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';

export default function FacturacionPage() {
  const { merchants, ledger, period, registerPayment, pushToast } = useTreetokensStore();

  const [selectedMerchantId, setSelectedMerchantId] = useState<string>(merchants[0]?.id ?? '');
  const [amountInput, setAmountInput] = useState<string>('1000000');
  const [referenceInput, setReferenceInput] = useState<string>('BANCOLOMBIA-2026-8841');
  const [ledgerMerchantFilter, setLedgerMerchantFilter] = useState<string>('ALL');

  const selectedMerchant = useMemo(
    () => merchants.find((m) => m.id === selectedMerchantId) ?? merchants[0] ?? null,
    [merchants, selectedMerchantId],
  );

  const parsedAmount = useMemo(() => parseCopInput(amountInput), [amountInput]);

  const projectedBalance = useMemo(() => {
    if (!selectedMerchant) return 0;
    return selectedMerchant.currentBalanceCop - parsedAmount;
  }, [parsedAmount, selectedMerchant]);

  const totalDebtCop = useMemo(
    () => merchants.reduce((acc, m) => acc + Math.max(0, m.currentBalanceCop), 0),
    [merchants],
  );

  const totalCollectedCop = useMemo(
    () =>
      ledger
        .filter((e) => e.entryType === 'CREDIT_PAYMENT')
        .reduce((acc, e) => acc + e.amountCop, 0),
    [ledger],
  );

  const filteredLedger = useMemo(() => {
    if (ledgerMerchantFilter === 'ALL') return ledger;
    return ledger.filter((entry) => entry.merchantId === ledgerMerchantFilter);
  }, [ledger, ledgerMerchantFilter]);

  const handleSubmitPayment = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedMerchant) return;
    if (parsedAmount <= 0) {
      pushToast('Ingresa un monto entero en COP mayor a 0', 'warning');
      return;
    }
    const created = registerPayment({
      merchantId: selectedMerchant.id,
      amountCop: parsedAmount,
      referenceId: referenceInput,
    });
    if (created) {
      setAmountInput('');
      setReferenceInput(`RECIBO-${Math.floor(1000 + Math.random() * 9000)}`);
    }
  };

  const handleExportLedgerCsv = () => {
    const headers = [
      'Fecha',
      'Comercio',
      'Tipo Asiento',
      'Referencia',
      'Monto COP',
      'Saldo Resultante COP',
    ];
    const rows = filteredLedger.map((entry) => [
      entry.displayTime,
      entry.merchantName,
      entry.entryType,
      entry.referenceId,
      entry.direction === 'CREDIT' ? -entry.amountCop : entry.amountCop,
      entry.resultingBalanceCop,
    ]);
    downloadCsv('treetokens-ledger-inmutable.csv', headers, rows);
    pushToast(`Libro contable exportado (${filteredLedger.length} asientos)`, 'info');
  };

  return (
    <DashboardShell>
      <div className="max-w-[1360px] mx-auto space-y-4">
        {/* Heading */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-[22px] font-bold tracking-tight text-[#111315]">
              Facturación Postpago y Libro Contable
            </h1>
            <p className="text-xs text-[#5A655D] mt-0.5">
              Corte {period} · Saldo rodante en pesos enteros (COP) respaldado por{' '}
              <code className="font-mono text-[11px] bg-[#E8E8EC] px-1.5 py-0.5 rounded">
                merchant_ledger
              </code>{' '}
              inmutable.
            </p>
          </div>
          <button
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-slate-200/80 shadow-pill text-xs font-semibold text-[#111315] hover:bg-slate-50 transition-colors"
            onClick={handleExportLedgerCsv}
            type="button"
          >
            <Download className="w-3.5 h-3.5 text-[#0F5132]" />
            <span>Exportar Ledger CSV</span>
          </button>
        </div>

        {/* Top Summary Row + Live Payment Calculator */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
          {/* Left 5 Cols: Debt Hero + Merchant Balances */}
          <div className="xl:col-span-5 flex flex-col gap-4">
            <div className="bg-[#EAF6EF] rounded-[20px] p-5 border border-[#CFE9D5]/80 shadow-card">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#0F5132] flex items-center gap-1.5">
                  <Wallet className="w-4 h-4" />
                  <span>Cartera postpago consolidada</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#D1F2DE] text-[#0F5132] text-[10px] font-semibold">
                  Sin cortes automáticos
                </span>
              </div>
              <p className="font-headline text-[34px] font-bold tracking-tight text-[#092013] tabular-nums mt-2">
                {formatCop(totalDebtCop)}
              </p>
              <div className="mt-3 pt-3 border-t border-[#CFE9D5] flex items-center justify-between text-xs text-[#354C3D]">
                <span>Recaudo registrado en libro:</span>
                <strong className="text-[#092013] tabular-nums">
                  {formatCop(totalCollectedCop)}
                </strong>
              </div>
            </div>

            {/* Merchant Quick Select Balances */}
            <div className="bg-white rounded-[20px] border border-slate-200/70 shadow-card p-4 flex-1">
              <p className="text-xs font-semibold text-[#111315] mb-3">
                Saldos rodantes por comercio (clic para abonar)
              </p>
              <div className="space-y-1.5">
                {merchants.map((merchant) => {
                  const isActive = selectedMerchant?.id === merchant.id;
                  return (
                    <button
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs transition-colors ${
                        isActive
                          ? 'bg-[#EAF6EF] text-[#092013] border border-[#CFE9D5]'
                          : 'bg-[#FAFAFB] hover:bg-[#F3F3F5] text-[#111315] border border-transparent'
                      }`}
                      key={merchant.id}
                      onClick={() => {
                        setSelectedMerchantId(merchant.id);
                        if (merchant.currentBalanceCop > 0) {
                          setAmountInput(String(merchant.currentBalanceCop));
                        }
                      }}
                      type="button"
                    >
                      <span className="font-semibold truncate">{merchant.name}</span>
                      <span className="font-mono font-bold tabular-nums shrink-0">
                        {formatCop(merchant.currentBalanceCop, false)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 7 Cols: Live Payment Calculator Card */}
          <div className="xl:col-span-7 bg-white rounded-[20px] border border-slate-200/70 shadow-card p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h2 className="font-headline text-base font-bold text-[#111315]">
                    Registrar pago / abono postpago (CREDIT_PAYMENT)
                  </h2>
                  <p className="text-xs text-[#5A655D]">
                    Inserta un asiento contable inmutable y recalcula el saldo rodante en tiempo real.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F3F3F5] text-[10px] font-mono font-semibold text-slate-600">
                  <Lock className="w-3 h-3 text-[#0F5132]" />
                  <span>APPEND-ONLY</span>
                </span>
              </div>

              <form className="mt-4 space-y-4" onSubmit={handleSubmitPayment}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                      htmlFor="payment-merchant-select"
                    >
                      Comercio aliado
                    </label>
                    <select
                      className="w-full h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200 text-xs font-medium text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                      id="payment-merchant-select"
                      onChange={(e) => setSelectedMerchantId(e.target.value)}
                      value={selectedMerchant?.id ?? ''}
                    >
                      {merchants.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({formatCop(m.currentBalanceCop, false)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5"
                      htmlFor="payment-reference-input"
                    >
                      Referencia bancaria / Recibo
                    </label>
                    <input
                      className="w-full h-10 px-3 rounded-xl bg-[#F5F5F7] border border-slate-200 text-xs font-mono text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                      id="payment-reference-input"
                      onChange={(e) => setReferenceInput(e.target.value)}
                      placeholder="BANCOLOMBIA-2026-8841"
                      type="text"
                      value={referenceInput}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                      htmlFor="payment-amount-input"
                    >
                      Monto del pago (entero COP, sin centavos)
                    </label>
                    {selectedMerchant && selectedMerchant.currentBalanceCop > 0 && (
                      <button
                        className="text-[11px] font-semibold text-[#0F5132] hover:underline"
                        onClick={() =>
                          setAmountInput(String(selectedMerchant.currentBalanceCop))
                        }
                        type="button"
                      >
                        Pagar saldo completo ({formatCop(selectedMerchant.currentBalanceCop, false)})
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-500">
                      $
                    </span>
                    <input
                      className="w-full h-11 pl-8 pr-14 rounded-xl bg-[#F5F5F7] border border-slate-200 text-base font-headline font-bold tabular-nums text-[#111315] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                      id="payment-amount-input"
                      inputMode="numeric"
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="0"
                      type="text"
                      value={amountInput}
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                      COP
                    </span>
                  </div>
                </div>

                {/* Live Rolling Balance Preview */}
                {selectedMerchant && (
                  <div className="rounded-2xl bg-[#FAFAFB] border border-slate-200/80 p-4 grid grid-cols-3 gap-3 text-center">
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-slate-500">
                        Saldo actual
                      </p>
                      <p className="font-headline text-sm font-bold text-[#111315] tabular-nums mt-0.5">
                        {formatCop(selectedMerchant.currentBalanceCop, false)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-[#0F5132]">
                        Abono aplicado
                      </p>
                      <p className="font-headline text-sm font-bold text-[#0F5132] tabular-nums mt-0.5">
                        -{formatCop(parsedAmount, false)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-slate-500">
                        Nuevo saldo rodante
                      </p>
                      <p
                        className={`font-headline text-sm font-bold tabular-nums mt-0.5 ${
                          projectedBalance <= 0 ? 'text-[#0F5132]' : 'text-[#111315]'
                        }`}
                      >
                        {formatCop(projectedBalance, false)}
                      </p>
                    </div>
                  </div>
                )}

                <button
                  className="w-full h-10 rounded-full bg-[#111315] text-white text-xs font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity shadow-sm"
                  type="submit"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#86EFAC]" />
                  <span>Confirmar asiento CREDIT_PAYMENT en libro inmutable</span>
                </button>
              </form>
            </div>
          </div>
        </section>

        {/* Immutable Ledger Audit Table */}
        <section className="bg-white rounded-[20px] border border-slate-200/70 shadow-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ReceiptText className="w-4 h-4 text-[#0F5132]" />
              <div>
                <h2 className="font-headline text-sm font-semibold text-[#111315]">
                  Libro contable inmutable (merchant_ledger)
                </h2>
                <p className="text-[11px] text-[#5A655D]">
                  Protegido contra UPDATE/DELETE · cada débito o abono guarda el saldo resultante.
                </p>
              </div>
            </div>

            <select
              aria-label="Filtrar libro por comercio"
              className="h-8 px-3 rounded-full bg-[#F5F5F7] border border-slate-200 text-xs text-[#111315] focus:outline-none focus:border-[#0F5132]"
              onChange={(e) => setLedgerMerchantFilter(e.target.value)}
              value={ledgerMerchantFilter}
            >
              <option value="ALL">Todos los comercios ({ledger.length})</option>
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse studio-table">
              <thead>
                <tr className="bg-[#FAFAFB] text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3.5">Fecha</th>
                  <th className="py-2.5 px-3">Comercio</th>
                  <th className="py-2.5 px-3">Tipo de asiento</th>
                  <th className="py-2.5 px-3">Referencia</th>
                  <th className="py-2.5 px-3 text-right">Movimiento COP</th>
                  <th className="py-2.5 px-3 text-right">Saldo resultante</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {filteredLedger.map((entry) => {
                  const isCredit = entry.direction === 'CREDIT';
                  return (
                    <tr className="hover:bg-[#FAFAFC] transition-colors" key={entry.id}>
                      <td className="py-2.5 px-3.5 text-slate-500 whitespace-nowrap">
                        {entry.displayTime}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#111315]">
                        {entry.merchantName}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {isCredit ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF6EF] text-[#0F5132] text-[11px] font-semibold font-mono">
                            <ArrowDownLeft className="w-3 h-3" />
                            <span>{entry.entryType}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F3F3F5] text-[#404942] text-[11px] font-semibold font-mono">
                            <ArrowUpRight className="w-3 h-3" />
                            <span>{entry.entryType}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                        {entry.referenceId}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums ${
                          isCredit ? 'text-[#0F5132]' : 'text-[#111315]'
                        }`}
                      >
                        {isCredit ? '-' : '+'}
                        {formatCop(entry.amountCop, false)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#111315] tabular-nums">
                        {formatCop(entry.resultingBalanceCop, false)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
