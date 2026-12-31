import Link from 'next/link';

import { formatCop, formatDateTime } from '@/lib/format';
import { describeAuthor } from '@/server/application/ledger-csv';
import type { LedgerEntry } from '@/server/application/ports/ledger.repository';
import { KIND_NAMES } from '@/server/domain/ledger';

interface MovementsTableProps {
  readonly entries: readonly LedgerEntry[];
  readonly emptyText: string;
}

const AMOUNT_CELL = 'whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums';

export function MovementsTable({ entries, emptyText }: MovementsTableProps) {
  if (entries.length === 0) {
    return <p className="px-5 py-10 text-center text-sm text-ink-secondary">{emptyText}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="studio-table w-full border-collapse text-left">
        <thead>
          <tr className="bg-surface-muted text-[11px] font-semibold text-ink-secondary">
            <th className="px-3.5 py-2.5" scope="col">Movimiento</th>
            <th className="px-3 py-2.5" scope="col">Comercio</th>
            <th className="px-3 py-2.5" scope="col">Referencia o motivo</th>
            <th className="px-3 py-2.5 text-right" scope="col">Cobro</th>
            <th className="px-3 py-2.5 text-right" scope="col">Pago</th>
            <th className="px-3 py-2.5" scope="col">Registrado por</th>
          </tr>
        </thead>
        <tbody className="text-xs">
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td className="whitespace-nowrap px-3.5 py-2.5">
                <p className="font-semibold">{KIND_NAMES[entry.kind]}</p>
                <p className="text-[11px] text-ink-secondary">{formatDateTime(entry.createdAt)}</p>
              </td>
              <td className="px-3 py-2.5">{entry.merchantName}</td>
              <td className="max-w-[320px] break-words px-3 py-2.5">
                <Description entry={entry} />
              </td>
              <td className={AMOUNT_CELL}>
                {entry.side === 'DEBIT' && formatCop(entry.amountCop)}
              </td>
              <td className={`${AMOUNT_CELL} text-forest`}>
                {entry.side === 'CREDIT' && formatCop(entry.amountCop)}
              </td>
              <td className="px-3 py-2.5 text-ink-secondary">{describeAuthor(entry)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The reference of an adjustment is an internal code: the reason says more. */
function Description({ entry: { orderId, reference, reason } }: { readonly entry: LedgerEntry }) {
  if (reason !== null) {
    return <span className="whitespace-pre-line">{reason}</span>;
  }
  return orderId === null ? (
    <span className="font-mono text-[12px]">{reference}</span>
  ) : (
    <Link
      className="font-mono text-[12px] font-semibold text-forest hover:underline"
      href={`/compensaciones/${orderId}`}
    >
      {reference}
    </Link>
  );
}
