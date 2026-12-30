import { AlertTriangle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { DetailCard, DetailRow, RawData } from '@/components/DetailCard';
import { FailureResolver } from '@/components/FailureResolver';
import { formatCo2, formatCop, formatDateTime, formatInt } from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import type { FailureDetail, FailureResolution } from '@/server/application/ports/failure.repository';
import { loadFailure } from '@/server/queries/failures.query';

export const metadata: Metadata = { title: 'Orden con error' };

type Purchase = NonNullable<FailureDetail['purchase']>;

function describeProject({ projectName, vintageYear }: Purchase): string {
  return vintageYear === null ? projectName : `${projectName} · ${vintageYear}`;
}

function Resolution({ resolution }: { readonly resolution: FailureResolution }) {
  const { kind, note, resolvedBy, resolvedAt } = resolution;
  return (
    <section
      className="flex gap-3 rounded-[20px] border border-mint-soft bg-mint p-5 text-sm text-mint-ink"
      role="status"
    >
      <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">
          {kind === 'CLOSED'
            ? 'Cerrada sin reintentar'
            : 'La orden volvió al proceso. En un minuto verás el resultado en la orden completa.'}
        </p>
        {note !== null && <p className="mt-1 whitespace-pre-line break-words">Motivo: {note}</p>}
        <p className="mt-1 text-mint-muted">
          {resolvedBy ?? 'Una cuenta que ya no existe'}
          {resolvedAt !== null && ` · ${formatDateTime(resolvedAt)}, hora de Colombia`}
        </p>
      </div>
    </section>
  );
}

function PurchaseClues({
  purchase,
  customerName,
}: {
  readonly purchase: Purchase;
  readonly customerName: string;
}) {
  return (
    <dl className="divide-y divide-slate-200/70 rounded-xl bg-canvas px-4 py-1 text-sm">
      <DetailRow label="Fecha de la compra">
        {purchase.requestedAt === null
          ? 'No se conoce'
          : `${formatDateTime(purchase.requestedAt)}, hora de Colombia`}
      </DetailRow>
      <DetailRow label="Proyecto">{describeProject(purchase)}</DetailRow>
      <DetailRow label="Cantidad">
        {purchase.kgCo2 === null ? 'No se conoce' : formatCo2(purchase.kgCo2)}
      </DetailRow>
      <DetailRow label="Nombre del comprador">{customerName}</DetailRow>
    </dl>
  );
}

export default async function FailurePage({
  params,
  searchParams,
}: PageProps<'/contingencia/[id]'>) {
  const failure = await loadFailure((await params).id);
  if (failure === null) {
    notFound();
  }
  const { order, purchase, cause, resolution } = failure;

  return (
    <>
      <Link
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:underline"
        href={panelHref('/contingencia', readParams(await searchParams))}
      >
        <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
        Volver a la lista
      </Link>

      <header>
        <h1 className="break-all font-headline text-[22px] font-bold tracking-tight">
          {order === null ? 'Aviso sin orden' : `Orden ${order.externalOrderId}`}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {order !== null && `${order.merchantName} · `}
          Falló el {formatDateTime(failure.createdAt)}, hora de Colombia
        </p>
      </header>

      <section
        className={`flex gap-3 rounded-[20px] border p-5 text-sm ${
          resolution === null
            ? 'border-rose-200 bg-rose-50 text-danger-ink'
            : 'border-slate-200/70 bg-surface text-ink-secondary'
        }`}
      >
        <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">{cause.text}</p>
          <p className="mt-1">
            Paso: {failure.stepName}. Intentos: {formatInt(failure.attempts)}. Código:{' '}
            <code className="font-mono text-xs">{cause.code}</code>
          </p>
        </div>
      </section>

      {resolution !== null && <Resolution resolution={resolution} />}

      <FailureResolver
        action={failure.action}
        failureId={failure.id}
        purchaseClues={
          order !== null &&
          purchase !== null && (
            <PurchaseClues customerName={order.customerName} purchase={purchase} />
          )
        }
      />

      <div className="grid grid-cols-2 items-start gap-4">
        {order !== null && purchase !== null && (
          <DetailCard title="Orden">
            <DetailRow label="Comercio">{order.merchantName}</DetailRow>
            <DetailRow label="Comprador">{order.customerName}</DetailRow>
            <DetailRow label="Correo">{purchase.customerEmail}</DetailRow>
            <DetailRow label="Bonos">{formatInt(purchase.bonos)}</DetailRow>
            <DetailRow label="Valor para el comercio">
              {formatCop(purchase.costMerchantCop)}
            </DetailRow>
            <DetailRow label="Detalle">
              <Link
                className="font-semibold text-forest hover:underline"
                href={`/compensaciones/${order.id}`}
              >
                Ver la orden completa
              </Link>
            </DetailRow>
          </DetailCard>
        )}
        <RawData
          data={failure.originalData}
          title={order === null ? 'Aviso tal como llegó' : 'Datos que envió el comercio'}
        />
      </div>
    </>
  );
}
