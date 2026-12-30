/** Last row seen. Lists continue after it, so far pages are as fast as the first one. */
export interface PageCursor {
  /** Exact database time, with microseconds: a JavaScript date would skip rows. */
  readonly createdAt: string;
  readonly id: string;
}

const CURSOR_FORMAT =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

export function encodeCursor({ createdAt, id }: PageCursor): string {
  return `${createdAt}_${id}`;
}

export function parseCursor(value: string | undefined): PageCursor | null {
  const match = CURSOR_FORMAT.exec(value ?? '');
  const createdAt = match?.[1];
  const id = match?.[2];
  if (createdAt === undefined || id === undefined || Number.isNaN(Date.parse(createdAt))) {
    return null;
  }
  return { createdAt, id };
}
