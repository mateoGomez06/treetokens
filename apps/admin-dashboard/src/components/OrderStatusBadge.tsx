import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';

import type { OrderGroup } from '@/server/domain/order-state';

const STYLES = {
  completada: { label: 'Completada', icon: CheckCircle2, style: 'bg-mint text-forest' },
  procesando: { label: 'Procesando', icon: RefreshCw, style: 'bg-amber-soft text-amber-ink' },
  pendiente: { label: 'Pendiente', icon: Clock, style: 'bg-slate-100 text-slate-700' },
  error: { label: 'Con error', icon: AlertTriangle, style: 'bg-danger-soft text-danger-ink' },
} as const;

export function OrderStatusBadge({ group }: { readonly group: OrderGroup }) {
  const { label, icon: Icon, style } = STYLES[group];
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${style}`}
    >
      <Icon aria-hidden="true" className="h-3 w-3" />
      {label}
    </span>
  );
}
