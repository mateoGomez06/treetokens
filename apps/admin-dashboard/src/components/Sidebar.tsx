'use client';

import { AlertTriangle, LayoutDashboard, LogOut, ReceiptText, Store, Trees } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

import { formatInt } from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import { signOut } from '@/server/actions/access.actions';

import { BrandLogo } from './BrandLogo';

/** Only the connected screens. The rest join the menu when they show real data. */
const NAV_ITEMS = [
  { href: '/', label: 'Resumen', icon: LayoutDashboard },
  { href: '/comercios', label: 'Comercios', icon: Store },
  { href: '/compensaciones', label: 'Compensaciones', icon: Trees },
  { href: '/facturacion', label: 'Facturación', icon: ReceiptText },
  { href: '/contingencia', label: 'Contingencia', icon: AlertTriangle },
] as const;

interface SidebarProps {
  readonly email: string;
  readonly roleName: string;
  readonly pendingFailures: number;
}

export function Sidebar({ email, roleName, pendingFailures }: SidebarProps) {
  const pathname = usePathname();
  const { mes, ambiente } = readParams(Object.fromEntries(useSearchParams()));

  return (
    <aside className="fixed left-0 top-0 z-40 flex h-full w-[200px] flex-col justify-between px-3 pb-5 pt-4">
      <div className="flex flex-col gap-5">
        <Link className="flex h-8 items-center gap-2 px-2" href="/">
          <BrandLogo size="sm" />
          <span className="font-headline text-sm font-semibold tracking-tight">Treetokens</span>
          <span className="rounded-full bg-surface-pill px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
            STA
          </span>
        </Link>
        <nav aria-label="Navegación principal" className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const isActive = href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] transition-colors ${
                  isActive
                    ? 'bg-white font-semibold shadow-pill'
                    : 'font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink'
                }`}
                href={panelHref(href, { mes, ambiente })}
                key={href}
              >
                <Icon
                  aria-hidden="true"
                  className={`h-[17px] w-[17px] shrink-0 ${isActive ? 'text-forest' : ''}`}
                />
                {label}
                {href === '/contingencia' && pendingFailures > 0 && (
                  <span className="ml-auto rounded-full bg-danger-soft px-1.5 text-[11px] font-semibold tabular-nums text-danger-ink">
                    {formatInt(pendingFailures)}
                    <span className="sr-only"> por resolver</span>
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="rounded-xl bg-white p-2.5 shadow-pill">
        <p className="truncate text-xs font-semibold" title={email}>
          {email}
        </p>
        <p className="text-[11px] text-ink-secondary">{roleName}</p>
        <form action={signOut}>
          <button
            className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-danger-ink transition-colors hover:bg-danger-soft"
            type="submit"
          >
            <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
            Cerrar sesión
          </button>
        </form>
      </div>
    </aside>
  );
}
