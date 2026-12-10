import { createHmac, timingSafeEqual } from 'node:crypto';

export const ANTI_REPLAY_WINDOW_SECONDS = 300;

const UNIX_EPOCH_SECONDS_REGEX = /^\d{9,11}$/;
const ISO_8601_UTC_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const SHA256_HEX_REGEX = /^[0-9a-fA-F]{64}$/;

export interface CanonicalSignatureInput {
  readonly timestamp: string;
  readonly method: string;
  readonly requestPath: string;
  readonly rawBody: string;
}

export interface TimestampValidationResult {
  readonly valid: boolean;
  readonly driftSeconds?: number;
  readonly reason?: 'INVALID_TIMESTAMP_FORMAT' | 'TIMESTAMP_OUT_OF_WINDOW';
}

/**
 * Parses X-Timestamp header supporting Unix Epoch in seconds or explicit ISO-8601 UTC string.
 * Returns epoch seconds (integer/float) or null if malformed.
 */
export function parseTimestampToEpochSeconds(timestampHeader: string): number | null {
  const trimmed = timestampHeader.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (UNIX_EPOCH_SECONDS_REGEX.test(trimmed)) {
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }

  if (ISO_8601_UTC_REGEX.test(trimmed)) {
    const parsedMs = Date.parse(trimmed);
    if (Number.isNaN(parsedMs)) {
      return null;
    }
    return parsedMs / 1000;
  }

  return null;
}

/**
 * Validates that |t_server_utc - t_request_utc| <= 300 seconds (Constitution Sec 3.2).
 */
export function validateAntiReplayWindow(
  timestampHeader: string,
  nowMs: number = Date.now(),
  maxWindowSeconds: number = ANTI_REPLAY_WINDOW_SECONDS,
): TimestampValidationResult {
  const requestEpochSeconds = parseTimestampToEpochSeconds(timestampHeader);
  if (requestEpochSeconds === null) {
    return { valid: false, reason: 'INVALID_TIMESTAMP_FORMAT' };
  }

  const serverEpochSeconds = nowMs / 1000;
  const driftSeconds = Math.abs(serverEpochSeconds - requestEpochSeconds);

  if (driftSeconds > maxWindowSeconds) {
    return {
      valid: false,
      driftSeconds,
      reason: 'TIMESTAMP_OUT_OF_WINDOW',
    };
  }

  return { valid: true, driftSeconds };
}

/**
 * Builds the canonical string per Constitution Sec 3.1:
 * timestamp + "." + http_method.toUpperCase() + "." + request_path + "." + raw_body_string
 */
export function buildCanonicalString(input: CanonicalSignatureInput): string {
  const queryIndex = input.requestPath.indexOf('?');
  const normalizedPath = queryIndex === -1 ? input.requestPath : input.requestPath.slice(0, queryIndex);
  return `${input.timestamp}.${input.method.toUpperCase()}.${normalizedPath}.${input.rawBody}`;
}

/**
 * Computes HMAC-SHA256 hex digest using the decrypted merchant secret.
 */
export function computeHmacSignature(secret: string, input: CanonicalSignatureInput): string {
  const canonical = buildCanonicalString(input);
  return createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}

/**
 * Constant-time verification of provided hex signature against expected HMAC-SHA256 digest.
 * Guards against malformed hex and unequal buffer lengths prior to crypto.timingSafeEqual.
 */
export function verifyHmacSignature(
  providedSignatureHex: string,
  secret: string,
  input: CanonicalSignatureInput,
): boolean {
  const trimmedSignature = providedSignatureHex.trim();
  if (!SHA256_HEX_REGEX.test(trimmedSignature)) {
    return false;
  }

  const expectedHex = computeHmacSignature(secret, input);
  const providedBuffer = Buffer.from(trimmedSignature.toLowerCase(), 'hex');
  const expectedBuffer = Buffer.from(expectedHex, 'hex');

  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer);
}
