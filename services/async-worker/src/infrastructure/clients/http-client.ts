import { describeError } from '../../domain/error-detail';

export type FetchFn = typeof fetch;

export type HttpOutcome =
  | {
      readonly kind: 'RESPONSE';
      readonly status: number;
      /** Undefined when the body is not JSON. */
      readonly json: unknown;
      readonly text: string;
    }
  /** The request certainly never reached the server. */
  | { readonly kind: 'NOT_CONNECTED'; readonly detail: string }
  /** The request may have been processed: timeout, dropped connection or unreadable body. */
  | { readonly kind: 'NO_ANSWER'; readonly timedOut: boolean; readonly detail: string };

/** Errors raised before any byte of the request is sent. Anything else counts as NO_ANSWER. */
const NOT_CONNECTED_CODES: ReadonlySet<string> = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

function readErrorCode(error: unknown): string | null {
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  if (typeof cause !== 'object' || cause === null || !('code' in cause)) {
    return null;
  }
  return typeof cause.code === 'string' ? cause.code : null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** One attempt, never follows redirects and never throws. */
export async function sendRequest(
  fetchFn: FetchFn,
  url: URL,
  init: Pick<RequestInit, 'method' | 'headers' | 'body'>,
  timeoutMs: number,
): Promise<HttpOutcome> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetchFn(url, { ...init, redirect: 'manual', signal });
    const text = await response.text();
    return { kind: 'RESPONSE', status: response.status, json: parseJson(text), text };
  } catch (error: unknown) {
    const code = readErrorCode(error);
    const detail = code ?? describeError(error);
    if (code !== null && NOT_CONNECTED_CODES.has(code)) {
      return { kind: 'NOT_CONNECTED', detail };
    }
    return { kind: 'NO_ANSWER', timedOut: signal.aborted, detail };
  }
}
