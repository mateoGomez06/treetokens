import Link from 'next/link';

import { formatCo2, formatCop, formatDateTime, formatInt } from '@/lib/format';
import { panelHref, type PanelParams } from '@/lib/panel-url';
import type { OrderSummary } from '@/server/application/ports/order.reader';

import { CertificateLink } from './CertificateLink';
import { OrderStatusBadge } from './OrderStatusBadge';

interface OrdersTableProps {
  readonly orders: readonly OrderSummary[];
  /** Filters of the current view, so the order page can return to it. */
  readonly params: PanelParams;
  readonly emptyText: string;
}

export function OrdersTable({ orders, params, emptyText }: OrdersTableProps) {
  if (orders.length === 0) {
    return <p className="px-5 py-10 text-center text-sm text-ink-secondary">{emptyText}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="studio-table w-full border-collapse text-left">
        <thead>
          <tr className="bg-surface-muted text-[11px] font-semibold text-ink-secondary">
            <th className="px-3.5 py-2.5" scope="col">Orden</th>
            <th className="px-3 py-2.5" scope="col">Comprador</th>
            <th className="px-3 py-2.5 text-right" scope="col">Bonos</th>
            <th className="px-3 py-2.5 text-right" scope="col">Valor</th>
            <th className="px-3 py-2.5" scope="col">Estado</th>
            <th className="px-3 py-2.5" scope="col">Certificado</th>
          </tr>
        </thead>
        <tbody className="text-xs">
          {orders.map((order) => (
            <tr className="relative transition-colors hover:bg-mint/50" key={order.id}>
              <td className="whitespace-nowrap px-3.5 py-2.5">
                <Link
                  className="font-mono text-[12px] font-semibold after:absolute after:inset-0 hover:underline"
                  href={panelHref(`/compensaciones/${order.id}`, params)}
                >
                  {order.externalOrderId}
                </Link>
                {order.isTest && (
                  <span className="ml-2 rounded-full bg-amber-soft px-1.5 py-0.5 text-[10px] font-semibold text-amber-ink">
                    Prueba
                  </span>
                )}
                <p className="text-[11px] text-ink-secondary">
                  {order.merchantName} · {formatDateTime(order.createdAt)}
                </p>
              </td>
              <td className="px-3 py-2.5">
                <p className="font-medium">{order.customerName}</p>
                <p className="text-[11px] text-ink-secondary">{order.maskedEmail}</p>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                <p className="font-semibold">{formatInt(order.bonos)}</p>
                <p className="text-[11px] text-ink-secondary">
                  {order.kgCo2 === null ? 'Por calcular' : `${formatCo2(order.kgCo2)} CO₂`}
                </p>
              </td>
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                {formatCop(order.costMerchantCop)}
              </td>
              <td className="px-3 py-2.5">
                <OrderStatusBadge group={order.group} />
              </td>
              <td className="whitespace-nowrap px-3 py-2.5">
                <CertificateLink certificate={order.certificate} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
