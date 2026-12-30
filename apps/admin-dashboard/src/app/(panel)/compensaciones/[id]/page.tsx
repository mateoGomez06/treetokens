import { AlertTriangle, ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { CertificateLink } from '@/components/CertificateLink';
import { DetailCard, DetailRow, RawData } from '@/components/DetailCard';
import { OrderStatusBadge } from '@/components/OrderStatusBadge';
import { formatCo2, formatCop, formatDateTime, formatDecimal, formatInt } from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import type { OrderDetail } from '@/server/application/ports/order.reader';
import { loadOrder } from '@/server/queries/orders.query';

export const metadata: Metadata = { title: 'Orden' };

const EMAIL_STATUS = {
  PENDING: 'Por enviar',
  SENT: 'Enviado',
  FAILED: 'No salió',
} as const;

function describeCharge(order: OrderDetail): string {
  const value = formatCop(order.costMerchantCop);
  if (order.isTest) {
    return `${value} (simulado, no se cobra)`;
  }
  return order.isPurchased ? value : `${value} (todavía sin cobrar)`;
}

export default async function OrderPage({
  params,
  searchParams,
}: PageProps<'/compensaciones/[id]'>) {
  const order = await loadOrder((await params).id);
  if (order === null) {
    notFound();
  }
  const { purchase } = order;
  const year = purchase.vintageYear === null ? '' : ` · ${purchase.vintageYear}`;

  return (
    <>
      <Link
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:underline"
        href={panelHref('/compensaciones', readParams(await searchParams))}
      >
        <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
        Volver a la lista
      </Link>

      <header>
        <div className="flex items-center gap-3">
          <h1 className="break-all font-headline text-[22px] font-bold tracking-tight">
            Orden {order.externalOrderId}
          </h1>
          <OrderStatusBadge group={order.group} />
          {order.isTest && (
            <span className="rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-semibold text-amber-ink">
              Prueba
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-ink-secondary">
          {order.merchantName} · Recibida el {formatDateTime(order.createdAt)}, hora de Colombia
        </p>
      </header>

      {order.failure !== null && (
        <section
          className={`flex gap-3 rounded-[20px] border p-5 text-sm ${
            order.group === 'error'
              ? 'border-rose-200 bg-rose-50 text-danger-ink'
              : 'border-amber-200 bg-amber-50 text-amber-ink'
          }`}
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">{order.failure.text}</p>
            <p className="mt-1">
              {order.group === 'error'
                ? 'El sistema ya no la reintenta sola.'
                : 'El sistema la está reintentando.'}{' '}
              Intentos: {formatInt(order.retryCount)}. Código:{' '}
              <code className="font-mono text-xs">{order.failure.code}</code>
            </p>
            {order.group === 'error' && order.failureId !== null && (
              <Link
                className="mt-2 inline-block font-semibold underline"
                href={`/contingencia/${order.failureId}`}
              >
                Resolver en Contingencia
              </Link>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 items-start gap-4">
        <DetailCard title="Cobro">
          <DetailRow label="Bonos">{formatInt(order.bonos)}</DetailRow>
          <DetailRow label="CO₂ compensado">
            {order.kgCo2 === null ? 'Por calcular' : formatCo2(order.kgCo2)}
          </DetailRow>
          <DetailRow label="Pagó el comprador">{formatCop(order.amountCustomerCop)}</DetailRow>
          <DetailRow label="Se cobra al comercio">{describeCharge(order)}</DetailRow>
        </DetailCard>

        <DetailCard title="Comprador">
          <DetailRow label="Nombre">{order.customerName}</DetailRow>
          <DetailRow label="Correo">{order.customerEmail}</DetailRow>
          <DetailRow label="Correo del certificado">
            {order.isTest ? 'No se envía en órdenes de prueba' : EMAIL_STATUS[order.emailStatus]}
          </DetailRow>
          <DetailRow label="Idioma">{order.certificateLanguage === 'es' ? 'Español' : 'Inglés'}</DetailRow>
        </DetailCard>

        <DetailCard title="Compra en ClimateTrade">
          <DetailRow label="Proyecto">
            {purchase.projectName}
            {year}
          </DetailRow>
          <DetailRow label="Referencia">{purchase.txId ?? 'Sin compra'}</DetailRow>
          <DetailRow label="Costo real">
            {purchase.cost === null
              ? 'Sin compra'
              : `${formatDecimal(purchase.cost.amount, 4)} ${purchase.cost.currency}`}
          </DetailRow>
          <DetailRow label="Tasa de cambio">
            {order.fxRate === null ? 'Sin aplicar' : `${formatDecimal(order.fxRate)} COP`}
          </DetailRow>
          <DetailRow label="Certificado">
            <CertificateLink certificate={order.certificate} />
          </DetailRow>
        </DetailCard>

        <RawData
          data={order.requestPayload}
          note={`Último cambio: ${formatDateTime(order.updatedAt)}`}
          title="Datos que envió el comercio"
        />
      </div>
    </>
  );
}
