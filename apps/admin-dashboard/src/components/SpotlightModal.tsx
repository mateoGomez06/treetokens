'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  LayoutDashboard,
  ReceiptText,
  Search,
  Settings,
  Store,
  Trees,
  X,
} from 'lucide-react';
import { formatCop } from '@/lib/format';
import { useTreetokensStore } from '@/lib/store';

interface SpotlightItem {
  id: string;
  group: 'Pantallas' | 'Comercios' | 'Compensaciones' | 'Contingencia DLQ';
  title: string;
  subtitle: string;
  badge?: string;
  href: string;
  icon: 'dashboard' | 'store' | 'trees' | 'receipt' | 'alert' | 'settings';
}

export function SpotlightModal() {
  const router = useRouter();
  const {
    isSpotlightOpen,
    setSpotlightOpen,
    merchants,
    compensations,
    dlqEvents,
    unresolvedDlqCount,
  } = useTreetokensStore();

  const [query, setQuery] = useState<string>('');
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSpotlightOpen(!isSpotlightOpen);
      } else if (event.key === 'Escape' && isSpotlightOpen) {
        event.preventDefault();
        setSpotlightOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSpotlightOpen, setSpotlightOpen]);

  useEffect(() => {
    if (isSpotlightOpen) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [isSpotlightOpen]);

  const items = useMemo<readonly SpotlightItem[]>(() => {
    const q = query.trim().toLowerCase();

    const routeItems: SpotlightItem[] = [
      {
        id: 'nav-resumen',
        group: 'Pantallas',
        title: 'Resumen Ejecutivo',
        subtitle: 'KPIs en vivo, curva de bonos e impacto ambiental',
        href: '/',
        icon: 'dashboard',
      },
      {
        id: 'nav-comercios',
        group: 'Pantallas',
        title: 'Comercios Aliados',
        subtitle: 'Tarifas COP, suspensión manual y llaves HMAC',
        href: '/comercios',
        icon: 'store',
      },
      {
        id: 'nav-compensaciones',
        group: 'Pantallas',
        title: 'Historial de Compensaciones',
        subtitle: 'Trazabilidad ClimateTrade, certificados PDF y hashes',
        href: '/compensaciones',
        icon: 'trees',
      },
      {
        id: 'nav-facturacion',
        group: 'Pantallas',
        title: 'Facturación y Libro Contable',
        subtitle: 'Corte mensual, saldo rodante y merchant_ledger inmutable',
        href: '/facturacion',
        icon: 'receipt',
      },
      {
        id: 'nav-contingencia',
        group: 'Pantallas',
        title: 'Centro de Contingencia (DLQ)',
        subtitle: 'Eventos preservados y reintento asistido',
        badge: unresolvedDlqCount > 0 ? `${unresolvedDlqCount} activos` : 'Al día',
        href: '/contingencia',
        icon: 'alert',
      },
      {
        id: 'nav-configuracion',
        group: 'Pantallas',
        title: 'Configuración y Roles RBAC',
        subtitle: 'Proyectos ClimateTrade CT #1050 / #1051 y usuarios',
        href: '/configuracion',
        icon: 'settings',
      },
    ];

    const merchantItems: SpotlightItem[] = merchants.map((m) => ({
      id: `merchant-${m.id}`,
      group: 'Comercios',
      title: m.name,
      subtitle: `${m.code} · Tarifa ${formatCop(m.costPerOffsetCop)} · Saldo ${formatCop(m.currentBalanceCop)}`,
      badge: m.status === 'ACTIVE' ? 'Activa' : 'Suspendida',
      href: `/comercios?selected=${encodeURIComponent(m.id)}`,
      icon: 'store',
    }));

    const orderItems: SpotlightItem[] = compensations.map((c) => ({
      id: `order-${c.id}`,
      group: 'Compensaciones',
      title: `#${c.externalOrderId} · ${c.merchantName}`,
      subtitle: `${c.customerFirstName} ${c.customerLastName} (${c.customerEmail}) · ${c.bonosQuantity} bono(s) · ${formatCop(c.amountCustomerCop)}`,
      badge: c.isTest ? 'Sandbox' : c.status,
      href: `/compensaciones?order=${encodeURIComponent(c.externalOrderId)}`,
      icon: 'trees',
    }));

    const dlqItems: SpotlightItem[] = dlqEvents
      .filter((ev) => !ev.isResolved)
      .map((ev) => ({
        id: `dlq-${ev.id}`,
        group: 'Contingencia DLQ',
        title: `${ev.orderId} · ${ev.errorCode}`,
        subtitle: `${ev.merchantName} · ${ev.customerName} · ${ev.retryCount}/${ev.maxRetries} intentos`,
        badge: 'Sin resolver',
        href: `/contingencia?order=${encodeURIComponent(ev.orderId)}`,
        icon: 'alert',
      }));

    const all = [...routeItems, ...merchantItems, ...orderItems, ...dlqItems];
    if (q.length === 0) {
      return [...routeItems, ...merchantItems.slice(0, 3), ...orderItems.slice(0, 4), ...dlqItems];
    }

    return all.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.badge?.toLowerCase().includes(q) ?? false),
    );
  }, [compensations, dlqEvents, merchants, query, unresolvedDlqCount]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isSpotlightOpen) {
    return null;
  }

  const handleSelect = (item: SpotlightItem) => {
    setSpotlightOpen(false);
    router.push(item.href);
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) =>
        items.length === 0 ? 0 : (prev - 1 + items.length) % items.length,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = items[activeIndex];
      if (chosen) {
        handleSelect(chosen);
      }
    }
  };

  const renderIcon = (icon: SpotlightItem['icon']) => {
    switch (icon) {
      case 'dashboard':
        return <LayoutDashboard className="w-4 h-4 text-zinc-400" />;
      case 'store':
        return <Store className="w-4 h-4 text-emerald-400" />;
      case 'trees':
        return <Trees className="w-4 h-4 text-emerald-300" />;
      case 'receipt':
        return <ReceiptText className="w-4 h-4 text-zinc-300" />;
      case 'alert':
        return <AlertTriangle className="w-4 h-4 text-rose-400" />;
      case 'settings':
        return <Settings className="w-4 h-4 text-zinc-400" />;
    }
  };

  const groups: ReadonlyArray<SpotlightItem['group']> = [
    'Pantallas',
    'Comercios',
    'Compensaciones',
    'Contingencia DLQ',
  ];

  return (
    <div
      aria-modal="true"
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[10vh] px-4 bg-black/45 backdrop-blur-sm"
      onClick={() => setSpotlightOpen(false)}
      role="dialog"
    >
      <div
        className="w-full max-w-[600px] rounded-[22px] bg-[#232326] text-zinc-100 shadow-modal border border-white/10 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top search bar */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
          <Search className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            ref={inputRef}
            className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-400 focus:outline-none"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Buscar pantalla, comercio, orden #ORD-8842 o error DLQ..."
            type="text"
            value={query}
          />
          {query.length > 0 && (
            <button
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              onClick={() => setQuery('')}
              type="button"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="px-2 py-0.5 text-[10px] font-mono rounded-md bg-white/10 text-zinc-300">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[400px] overflow-y-auto py-2 px-2">
          {items.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-medium text-zinc-300">
                Sin coincidencias para &ldquo;{query}&rdquo;
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                Prueba buscando ORD-8842, EcoModa, Tienda Demo o CLIMATETRADE
              </p>
            </div>
          ) : (
            groups.map((groupName) => {
              const groupItems = items.filter((it) => it.group === groupName);
              if (groupItems.length === 0) return null;
              return (
                <div className="mb-2 last:mb-0" key={groupName}>
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    {groupName}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {groupItems.map((item) => {
                      const flatIndex = items.findIndex((i) => i.id === item.id);
                      const isSelected = flatIndex === activeIndex;
                      return (
                        <button
                          className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                            isSelected
                              ? 'bg-white/12 text-white'
                              : 'text-zinc-200 hover:bg-white/[0.06]'
                          }`}
                          key={item.id}
                          onClick={() => handleSelect(item)}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          type="button"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                              {renderIcon(item.icon)}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate">
                                {item.title}
                              </p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {item.subtitle}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {item.badge && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-white/10 text-zinc-200">
                                {item.badge}
                              </span>
                            )}
                            <ArrowRight
                              className={`w-3.5 h-3.5 transition-opacity ${
                                isSelected ? 'opacity-100 text-emerald-400' : 'opacity-30'
                              }`}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer hints */}
        <div className="px-4 py-2.5 border-t border-white/10 bg-black/20 flex items-center justify-between text-[11px] text-zinc-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px]">↑↓</kbd>
              Navegar
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px]">↵</kbd>
              Abrir
            </span>
          </div>
          <span className="font-mono text-[10px] text-emerald-400/90">
            Treetokens Spotlight · STA
          </span>
        </div>
      </div>
    </div>
  );
}
