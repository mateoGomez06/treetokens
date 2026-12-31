const COLOMBIA_TIME_ZONE = 'America/Bogota';

const integerFormat = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

const dateTimeFormat = new Intl.DateTimeFormat('es-CO', {
  timeZone: COLOMBIA_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Sorts and adds up in a spreadsheet: `2026-12-30 16:14`. Swedish writes dates this way. */
const sheetDateTimeFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: COLOMBIA_TIME_ZONE,
  dateStyle: 'short',
  timeStyle: 'short',
});

export function formatInt(value: number): string {
  return integerFormat.format(value);
}

/** Whole pesos, as the ledger stores them. */
export function formatCop(amount: number): string {
  return `${amount < 0 ? '-' : ''}$${integerFormat.format(Math.abs(amount))}`;
}

/** What a merchant owes. Below zero, STA owes it instead. */
export function formatBalance(amount: number): string {
  return amount < 0 ? `${formatCop(-amount)} a favor` : formatCop(amount);
}

export function formatDecimal(value: number, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat('es-CO', { maximumFractionDigits }).format(value);
}

/** Kilograms up to one ton, tons from there on. */
export function formatCo2(kg: number): string {
  return kg < 1000 ? `${formatDecimal(kg)} kg` : `${formatDecimal(kg / 1000)} t`;
}

/** Short on purpose, so it fits in a table row: `30 dic 2026, 16:14`. */
export function formatDateTime(date: Date): string {
  const parts = Object.fromEntries(
    dateTimeFormat.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${parts.day} ${parts.month?.replace('.', '')} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

export function formatSheetDateTime(date: Date): string {
  return sheetDateTimeFormat.format(date);
}

/** Lists only show enough of the buyer's email to recognize it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at < 1 ? '•••' : `${email.slice(0, 1)}•••${email.slice(at)}`;
}
