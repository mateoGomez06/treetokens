import type { MerchantStatus } from '@/server/domain/merchant';

const STYLES = {
  ACTIVE: { label: 'Activo', style: 'bg-mint text-forest' },
  SUSPENDED: { label: 'Suspendido', style: 'bg-danger-soft text-danger-ink' },
  INACTIVE: { label: 'Inactivo', style: 'bg-slate-100 text-slate-700' },
} as const;

export function MerchantStatusBadge({ status }: { readonly status: MerchantStatus }) {
  const { label, style } = STYLES[status];
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${style}`}
    >
      {label}
    </span>
  );
}
