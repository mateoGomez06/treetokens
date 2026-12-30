export type Certificate =
  | { readonly kind: 'AVAILABLE'; readonly url: string }
  /** Made by the worker simulator: the link leads nowhere. */
  | { readonly kind: 'SIMULATED' }
  | { readonly kind: 'NOT_READY' };

export function toCertificate(rawUrl: string | null, isTest: boolean): Certificate {
  if (isTest) {
    return { kind: 'SIMULATED' };
  }
  if (rawUrl === null || !URL.canParse(rawUrl)) {
    return { kind: 'NOT_READY' };
  }
  const url = new URL(rawUrl);
  if (url.hostname.endsWith('.invalid')) {
    return { kind: 'SIMULATED' };
  }
  // A link from outside must never run code in the panel (`javascript:`).
  return url.protocol === 'https:' ? { kind: 'AVAILABLE', url: url.href } : { kind: 'NOT_READY' };
}
