import { formatSheetDateTime } from '../../lib/format';
import type { LedgerEntry } from './ports/ledger.repository';
import { KIND_NAMES } from '../domain/ledger';

const HEADERS = [
  'Fecha',
  'Comercio',
  'Tipo',
  'Referencia',
  'Cobro COP',
  'Pago COP',
  'Motivo',
  'Registrado por',
] as const;

/** Without this mark, Excel shows accents as strange symbols. */
const UTF8_MARK = '\uFEFF';

/** A spreadsheet would run a text that starts like this as a formula. */
const FORMULA_START = /^[=+\-@\t\r\n]/;

function toCell(text: string): string {
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function describeAuthor({ kind, registeredBy }: LedgerEntry): string {
  return registeredBy ?? (kind === 'CHARGE' ? 'Sistema' : 'No se conoce');
}

/** Separated by semicolons, as Excel in Spanish expects. Amounts have no sign or separators. */
export function toLedgerCsv(entries: readonly LedgerEntry[]): string {
  const rows = entries.map((entry) => [
    formatSheetDateTime(entry.createdAt),
    toCell(entry.merchantName),
    KIND_NAMES[entry.kind],
    toCell(entry.reference),
    entry.side === 'DEBIT' ? entry.amountCop : '',
    entry.side === 'CREDIT' ? entry.amountCop : '',
    toCell(entry.reason ?? ''),
    toCell(describeAuthor(entry)),
  ]);
  return UTF8_MARK + [HEADERS, ...rows].map((row) => `${row.join(';')}\r\n`).join('');
}
