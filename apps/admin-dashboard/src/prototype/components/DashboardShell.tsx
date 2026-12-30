'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Plus,
  ReceiptText,
  Search,
  Settings,
  Store,
  Trees,
} from 'lucide-react';
import { useTreetokensStore } from '@/lib/store';
import type { BillingPeriod } from '@/lib/types';
import { BrandLogo } from './BrandLogo';
import { CertificatePreviewModal } from './CertificatePreviewModal';
import { InviteUserModal } from './InviteUserModal';
import { NewMerchantModal } from './NewMerchantModal';
import { SecretRevealModal } from './SecretRevealModal';
import { SpotlightModal } from './SpotlightModal';

const PERIOD_OPTIONS: readonly BillingPeriod[] = [
  'Dic 2026',
  'Nov 2026',
  'Oct 2026',
  'Sep 2026',
];

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isContingencia?: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: '/', label: 'Resumen', icon: LayoutDashboard },
  { href: '/comercios', label: 'Comercios', icon: Store },
  { href: '/compensaciones', label: 'Compensaciones', icon: Trees },
  { href: '/facturacion', label: 'Facturación', icon: ReceiptText },
  { href: '/contingencia', label: 'Contingencia', icon: AlertTriangle, isContingencia: true },
  { href: '/configuracion', label: 'Ajustes', icon: Settings },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    environment,
    setEnvironment,
    period,
    setPeriod,
    unresolvedDlqCount,
    setSpotlightOpen,
    setNewMerchantModalOpen,
    setInviteUserModalOpen,
    toasts,
  } = useTreetokensStore();

  const [periodMenuOpen, setPeriodMenuOpen] = useState<boolean>(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState<boolean>(false);

  const searchPlaceholder =
    pathname === '/facturacion'
      ? 'Buscar factura, referencia o comercio...'
      : pathname === '/contingencia'
        ? 'Buscar orden fallida o código de error...'
        : pathname === '/configuracion'
          ? 'Buscar proyecto o usuario...'
          : 'Buscar orden, comercio o certificado...';

  const handlePrimaryCta = () => {
    if (pathname === '/configuracion') {
      setInviteUserModalOpen(true);
      return;
    }
    if (pathname === '/facturacion') {
      const paymentEl = document.getElementById('payment-amount-input');
      if (paymentEl) {
        paymentEl.focus();
        paymentEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }
    setNewMerchantModalOpen(true);
  };

  const primaryCtaLabel =
    pathname === '/configuracion'
      ? '+ Invitar usuario'
      : pathname === '/facturacion'
        ? '+ Registrar pago'
        : '+ Nuevo comercio';

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#111315] font-sans">
      {/* Floating Left Rail (180px borderless on Titanium Pearl) */}
      <aside className="fixed left-0 top-0 h-full w-[180px] bg-[#F5F5F7] z-40 flex flex-col justify-between pt-4 pb-5 px-3 select-none">
        <div className="flex flex-col gap-5">
          {/* Brand Header */}
          <Link className="flex items-center gap-2 px-2 h-8 group" href="/">
            <BrandLogo size="sm" />
            <span className="font-headline font-semibold text-sm tracking-tight text-[#111315]">
              Treetokens
            </span>
            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded-full bg-[#E8E8EC] text-[#404942]">
              STA
            </span>
          </Link>

          {/* Navigation */}
          <nav aria-label="Navegación principal" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === '/'
                  ? pathname === '/'
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);

              return (
                <Link
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-[13px] transition-all ${
                    isActive
                      ? 'bg-white text-[#111315] font-semibold shadow-pill'
                      : 'text-[#404942] font-medium hover:bg-[#EAEAEF] hover:text-[#111315]'
                  }`}
                  href={item.href}
                  key={item.href}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-[17px] h-[17px] shrink-0 ${
                        isActive ? 'text-[#0F5132]' : 'text-[#5A655D]'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.isContingencia && unresolvedDlqCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded-full bg-[#FFE4E6] text-[#881337] tabular-nums">
                      {unresolvedDlqCount}
                    </span>
                  )}
                  {item.isContingencia && unresolvedDlqCount === 0 && (
                    <span className="w-2 h-2 rounded-full bg-[#0F5132]" title="Sin incidentes" />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Bottom Operator Card */}
        <button
          className="w-full text-left px-2.5 py-2.5 rounded-xl bg-white shadow-pill hover:shadow-card transition-shadow flex items-center justify-between gap-2"
          onClick={() => router.push('/configuracion')}
          type="button"
        >
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#111315] truncate">María Gómez</p>
            <p className="text-[10px] text-[#5A655D] truncate">Admin STA · SUPERADMIN</p>
          </div>
          <span className="w-2 h-2 rounded-full bg-[#0F5132] shrink-0" />
        </button>
      </aside>

      {/* Main Content Container */}
      <div className="pl-[180px] min-h-screen flex flex-col">
        {/* Compact Single-Line Top Bar (64px) */}
        <header className="sticky top-0 h-16 bg-[#F5F5F7]/85 backdrop-blur-xl border-b border-slate-200/60 z-30">
          <div className="h-16 w-full px-6 flex items-center justify-between gap-3 whitespace-nowrap">
            {/* Spotlight Search Pill */}
            <button
              className="flex items-center gap-2 w-[310px] xl:w-[340px] h-9 px-3.5 rounded-full bg-white shadow-pill border border-slate-200/60 hover:border-slate-300/80 transition-colors text-left"
              onClick={() => setSpotlightOpen(true)}
              type="button"
            >
              <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="text-xs text-slate-500 flex-1 truncate">{searchPlaceholder}</span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#F0F0F3] text-slate-600 shrink-0">
                ⌘ K
              </kbd>
            </button>

            {/* Right Controls */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Environment Switch: Producción | Sandbox */}
              <div
                aria-label="Selector de entorno"
                className="flex items-center p-0.5 rounded-full bg-[#E6E6EB]"
                role="group"
              >
                <button
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs transition-all ${
                    environment === 'PRODUCTION'
                      ? 'bg-white text-[#111315] font-semibold shadow-pill'
                      : 'text-[#404942] font-medium hover:text-[#111315]'
                  }`}
                  onClick={() => setEnvironment('PRODUCTION')}
                  type="button"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0F5132]" />
                  <span>Producción</span>
                </button>
                <button
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs transition-all ${
                    environment === 'SANDBOX'
                      ? 'bg-amber-100 text-amber-950 font-semibold shadow-pill'
                      : 'text-[#404942] font-medium hover:text-[#111315]'
                  }`}
                  onClick={() => setEnvironment('SANDBOX')}
                  type="button"
                >
                  {environment === 'SANDBOX' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                  )}
                  <span>Sandbox</span>
                </button>
              </div>

              {/* Period Selector */}
              <div className="relative">
                <button
                  className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-white text-[#111315] text-xs font-medium shadow-pill border border-slate-200/60 hover:bg-slate-50 transition-colors"
                  onClick={() => {
                    setPeriodMenuOpen((prev) => !prev);
                    setProfileMenuOpen(false);
                  }}
                  type="button"
                >
                  <span>{period}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                </button>
                {periodMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-36 rounded-2xl bg-white shadow-card border border-slate-200/80 p-1.5 z-50">
                    {PERIOD_OPTIONS.map((option) => (
                      <button
                        className={`w-full text-left px-3 py-1.5 rounded-xl text-xs transition-colors ${
                          period === option
                            ? 'bg-[#EAF6EF] text-[#0F5132] font-semibold'
                            : 'text-slate-700 hover:bg-[#F5F5F7]'
                        }`}
                        key={option}
                        onClick={() => {
                          setPeriod(option);
                          setPeriodMenuOpen(false);
                        }}
                        type="button"
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Primary Obsidian CTA */}
              <button
                className="flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#111315] text-white text-xs font-medium hover:opacity-90 transition-opacity shadow-sm"
                onClick={handlePrimaryCta}
                type="button"
              >
                <Plus className="w-3.5 h-3.5 hidden" />
                <span>{primaryCtaLabel}</span>
              </button>

              {/* Avatar MG with Logout menu */}
              <div className="relative">
                <button
                  aria-label="Menú de usuario"
                  className="w-8 h-8 rounded-full bg-[#0F5132] text-white flex items-center justify-center text-xs font-semibold hover:opacity-95 transition-opacity shadow-sm"
                  onClick={() => {
                    setProfileMenuOpen((prev) => !prev);
                    setPeriodMenuOpen(false);
                  }}
                  type="button"
                >
                  MG
                </button>
                {profileMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-52 rounded-2xl bg-white shadow-card border border-slate-200/80 p-1.5 z-50">
                    <div className="px-3 py-2 border-b border-slate-100">
                      <p className="text-xs font-semibold text-[#111315]">María Gómez</p>
                      <p className="text-[11px] font-mono text-slate-500 truncate">
                        admin@savingtheamazon.org
                      </p>
                    </div>
                    <button
                      className="w-full flex items-center gap-2 px-3 py-2 mt-1 rounded-xl text-xs text-slate-700 hover:bg-[#F5F5F7]"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        router.push('/configuracion');
                      }}
                      type="button"
                    >
                      <Settings className="w-3.5 h-3.5 text-slate-500" />
                      <span>Configuración RBAC</span>
                    </button>
                    <button
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-rose-700 hover:bg-rose-50"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        router.push('/login');
                      }}
                      type="button"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Cerrar sesión</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Sandbox Mode Top Amber Strip */}
        {environment === 'SANDBOX' && (
          <div className="bg-amber-50 border-b border-amber-200/80 px-6 py-2 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-amber-950">
              <FlaskConical className="w-4 h-4 text-amber-700 shrink-0" />
              <span className="font-semibold">Modo Sandbox activo (is_test = true)</span>
              <span className="text-amber-800 hidden sm:inline">
                · Compensaciones simuladas sin cobro real en ClimateTrade ni débito contable.
              </span>
            </div>
            <button
              className="px-3 py-1 rounded-full bg-white border border-amber-300 text-[11px] font-semibold text-amber-950 hover:bg-amber-100 transition-colors shrink-0"
              onClick={() => setEnvironment('PRODUCTION')}
              type="button"
            >
              Volver a Producción
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 w-full px-6 py-4">{children}</main>
      </div>

      {/* Global Overlays */}
      <SpotlightModal />
      <NewMerchantModal />
      <InviteUserModal />
      <CertificatePreviewModal />
      <SecretRevealModal />

      {/* Apple-style Floating Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-6 z-[110] flex flex-col gap-2 pointer-events-none">
          {toasts.map((toast) => (
            <div
              className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-full shadow-card text-xs font-medium border ${
                toast.tone === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : toast.tone === 'info'
                    ? 'bg-[#232326] border-white/10 text-white'
                    : 'bg-[#0F5132] border-emerald-900/20 text-white'
              }`}
              key={toast.id}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{toast.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
