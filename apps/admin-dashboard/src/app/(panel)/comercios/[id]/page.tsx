import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { DetailCard, DetailRow } from '@/components/DetailCard';
import { MerchantEditor } from '@/components/MerchantEditor';
import { MerchantKeys } from '@/components/MerchantKeys';
import { MerchantStatusBadge } from '@/components/MerchantStatusBadge';
import { MerchantStatusControl } from '@/components/MerchantStatusControl';
import { formatBalance, formatCop, formatDateTime } from '@/lib/format';
import { panelHref, readParams } from '@/lib/panel-url';
import { loadMerchant } from '@/server/queries/merchants.query';

export const metadata: Metadata = { title: 'Comercio' };

const LINK = 'font-semibold text-forest hover:underline';

export default async function MerchantPage({
  params,
  searchParams,
}: PageProps<'/comercios/[id]'>) {
  const found = await loadMerchant((await params).id);
  if (found === null) {
    notFound();
  }
  const { merchant, canManage } = found;
  const { id, code, name, contactEmail, rateCop, status } = merchant;

  const details = (
    <DetailCard title="Datos">
      <DetailRow label="Código">{code}</DetailRow>
      <DetailRow label="Correo de contacto">{contactEmail}</DetailRow>
      <DetailRow label="Tarifa por bono">{formatCop(rateCop)}</DetailRow>
      <DetailRow label="Saldo de hoy">{formatBalance(merchant.balanceCop)}</DetailRow>
      <DetailRow label="Creado">{formatDateTime(merchant.createdAt)}</DetailRow>
      <DetailRow label="Ver">
        <span className="flex gap-4">
          <Link className={LINK} href={panelHref('/compensaciones', { comercio: code })}>
            Sus órdenes
          </Link>
          <Link className={LINK} href={panelHref('/facturacion', { comercio: code })}>
            Su cuenta
          </Link>
        </span>
      </DetailRow>
    </DetailCard>
  );

  return (
    <>
      <Link
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:underline"
        href={panelHref('/comercios', readParams(await searchParams))}
      >
        <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
        Volver a la lista
      </Link>

      <header className="flex items-center gap-3">
        <h1 className="break-words font-headline text-[22px] font-bold tracking-tight">{name}</h1>
        <MerchantStatusBadge status={status} />
      </header>

      <div className="grid grid-cols-2 items-start gap-4">
        {canManage ? (
          <MerchantEditor merchant={{ id, name, contactEmail, rateCop }}>{details}</MerchantEditor>
        ) : (
          details
        )}
        {status !== 'INACTIVE' && <MerchantStatusControl merchantId={id} status={status} />}
      </div>

      <MerchantKeys canManage={canManage} keys={merchant.keys} merchantId={id} />
    </>
  );
}
