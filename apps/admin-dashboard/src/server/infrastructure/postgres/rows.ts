import type { PageCursor } from '../../domain/page-cursor';

/** Text with microseconds: a JavaScript date would lose them and the next page would skip rows. */
export function exactTimeSql(column: string): string {
  return `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

interface PagedRow {
  readonly id: string;
  readonly exact_created_at: string;
}

/** `rows` holds one more than `limit` when there is another page. */
export function takePage<Row extends PagedRow>(
  rows: readonly Row[],
  limit: number,
): { readonly visible: readonly Row[]; readonly next: PageCursor | null } {
  const visible = rows.slice(0, limit);
  const last = visible.at(-1);
  return {
    visible,
    next:
      rows.length > limit && last !== undefined
        ? { createdAt: last.exact_created_at, id: last.id }
        : null,
  };
}

/** Totals always return one row, even without data. */
export function onlyRow<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined) {
    throw new Error('The totals query returned no rows');
  }
  return row;
}

/** PostgreSQL sends BIGINT and NUMERIC as text. */
export function toNumber(value: string | null): number | null {
  return value === null ? null : Number(value);
}
