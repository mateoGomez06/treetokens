import Link from 'next/link';

import { panelHref, type PanelParams } from '@/lib/panel-url';
import { encodeCursor, type PageCursor } from '@/server/domain/page-cursor';

interface Tab {
  /** Undefined for the tab that needs no filter. */
  readonly estado: string | undefined;
  readonly label: string;
  readonly isActive: boolean;
}

interface StatusTabsProps {
  readonly path: string;
  readonly params: PanelParams;
  readonly tabs: readonly Tab[];
}

export function StatusTabs({ path, params, tabs }: StatusTabsProps) {
  return (
    <nav aria-label="Estado" className="flex w-fit items-center rounded-full bg-surface-pill p-1">
      {tabs.map(({ estado, label, isActive }) => (
        <Link
          aria-current={isActive ? 'true' : undefined}
          className={`rounded-full px-3 py-1 text-xs transition-colors ${
            isActive
              ? 'bg-white font-semibold shadow-pill'
              : 'font-medium text-ink-secondary hover:text-ink'
          }`}
          href={panelHref(path, { ...params, estado, desde: undefined })}
          key={label}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

interface PageLinksProps {
  readonly path: string;
  readonly params: PanelParams;
  readonly isFirstPage: boolean;
  readonly next: PageCursor | null;
}

const PAGE_LINK = 'font-semibold text-forest hover:underline';

export function PageLinks({ path, params, isFirstPage, next }: PageLinksProps) {
  if (isFirstPage && next === null) {
    return null;
  }
  return (
    <div className="flex items-center justify-between border-t border-slate-200/70 px-5 py-3 text-xs">
      <span>
        {!isFirstPage && (
          <Link className={PAGE_LINK} href={panelHref(path, { ...params, desde: undefined })}>
            Volver a las más recientes
          </Link>
        )}
      </span>
      {next !== null && (
        <Link className={PAGE_LINK} href={panelHref(path, { ...params, desde: encodeCursor(next) })}>
          Ver más antiguas
        </Link>
      )}
    </div>
  );
}
