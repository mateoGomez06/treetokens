import { createHash } from 'node:crypto';

/**
 * Recursively canonicalizes any JSON-compatible value by sorting object keys
 * lexicographically (UTF-16 code units) and omitting undefined object properties.
 */
function normalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => normalizeValue(item));
  }

  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const normalized: Record<string, unknown> = {};

  for (const key of sortedKeys) {
    const prop = record[key];
    if (prop !== undefined) {
      normalized[key] = normalizeValue(prop);
    }
  }

  return normalized;
}

/**
 * Produces a deterministic compact JSON representation suitable for hashing.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalizeValue(value));
}

/**
 * Computes a lowercase 64-char hex SHA-256 digest of the canonicalized JSON payload.
 */
export function computePayloadHash(payload: unknown): string {
  const serialized = canonicalJson(payload);
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}
