/** Filters allowed in the address. The searched text never is: it can be a buyer's email. */
export const FILTER_KEYS = ['mes', 'ambiente', 'estado', 'comercio', 'desde'] as const;

export type FilterKey = (typeof FILTER_KEYS)[number];
export type PanelParams = Readonly<Partial<Record<FilterKey, string>>>;

/** Keeps the known filters and drops everything else. */
export function readParams(
  source: Readonly<Record<string, string | readonly string[] | undefined>>,
): PanelParams {
  const params: Partial<Record<FilterKey, string>> = {};
  for (const key of FILTER_KEYS) {
    const value = source[key];
    if (typeof value === 'string' && value.length > 0) {
      params[key] = value;
    }
  }
  return params;
}

export function panelHref(path: string, params: PanelParams): string {
  const query = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = params[key];
    if (value !== undefined && value.length > 0) {
      query.set(key, value);
    }
  }
  return query.size === 0 ? path : `${path}?${query.toString()}`;
}
