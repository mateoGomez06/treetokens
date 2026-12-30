/** Colombia has no daylight saving time, so the offset never changes. */
const COLOMBIA_OFFSET_HOURS = 5;
const HOUR_MS = 3_600_000;

const MONTH_FORMAT = /^(20\d{2})-(0[1-9]|1[0-2])$/;

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

/** Calendar month in Colombia, written as `2026-12`. */
export interface Month {
  readonly year: number;
  /** From 1 to 12. */
  readonly month: number;
}

export interface UtcRange {
  readonly from: Date;
  /** Not included. */
  readonly to: Date;
}

export function parseMonth(value: string | undefined): Month | null {
  const match = MONTH_FORMAT.exec(value ?? '');
  return match === null ? null : { year: Number(match[1]), month: Number(match[2]) };
}

export function currentMonth(now: Date): Month {
  const colombia = new Date(now.getTime() - COLOMBIA_OFFSET_HOURS * HOUR_MS);
  return { year: colombia.getUTCFullYear(), month: colombia.getUTCMonth() + 1 };
}

export function addMonths({ year, month }: Month, amount: number): Month {
  const index = year * 12 + (month - 1) + amount;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function startOf({ year, month }: Month): Date {
  return new Date(Date.UTC(year, month - 1, 1, COLOMBIA_OFFSET_HOURS));
}

export function toUtcRange(month: Month): UtcRange {
  return { from: startOf(month), to: startOf(addMonths(month, 1)) };
}

export function formatMonthKey({ year, month }: Month): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function formatMonthName({ year, month }: Month): string {
  return `${MONTH_NAMES[month - 1] ?? ''} ${year}`;
}

/** From the current month back to the first one with data, newest first. */
export function listMonths(first: Month, last: Month): readonly Month[] {
  const months: Month[] = [];
  for (let month = last; !isBefore(month, first); month = addMonths(month, -1)) {
    months.push(month);
  }
  return months;
}

export function isBefore(a: Month, b: Month): boolean {
  return a.year * 12 + a.month < b.year * 12 + b.month;
}
