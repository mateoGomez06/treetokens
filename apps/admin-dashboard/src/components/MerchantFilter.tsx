'use client';

import { usePathname, useRouter } from 'next/navigation';

import { panelHref, type PanelParams } from '@/lib/panel-url';

interface MerchantFilterProps {
  readonly merchants: readonly { readonly code: string; readonly name: string }[];
  readonly params: PanelParams;
}

export function MerchantFilter({ merchants, params }: MerchantFilterProps) {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <select
      aria-label="Comercio"
      className="h-8 max-w-[240px] rounded-full border border-slate-200/80 bg-white px-3 text-xs font-medium shadow-pill"
      onChange={(event) =>
        router.push(
          panelHref(pathname, { ...params, comercio: event.target.value, desde: undefined }),
        )
      }
      value={params.comercio ?? ''}
    >
      <option value="">Todos los comercios</option>
      {merchants.map(({ code, name }) => (
        <option key={code} value={code}>
          {name}
        </option>
      ))}
    </select>
  );
}
