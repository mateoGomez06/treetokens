import {
  ANTI_REPLAY_WINDOW_SECONDS,
  buildCanonicalString,
  computeHmacSignature,
  parseTimestampToEpochSeconds,
  validateAntiReplayWindow,
  verifyHmacSignature,
} from '../../../src/domain/crypto/hmac-verifier';

describe('hmac-verifier (Constitution Sec 3.1 & 3.2)', () => {
  const FIXED_NOW_MS = Date.UTC(2026, 11, 1, 15, 0, 0); // 2026-12-01T15:00:00Z
  const FIXED_NOW_EPOCH_SEC = Math.floor(FIXED_NOW_MS / 1000);
  const SECRET = 'test_secret_key_for_tienda_demo_sta_treetokens';

  describe('parseTimestampToEpochSeconds', () => {
    it('parses valid Unix Epoch seconds string', () => {
      expect(parseTimestampToEpochSeconds(String(FIXED_NOW_EPOCH_SEC))).toBe(FIXED_NOW_EPOCH_SEC);
    });

    it('parses valid ISO-8601 UTC timestamp string', () => {
      expect(parseTimestampToEpochSeconds('2026-12-01T15:00:00Z')).toBe(FIXED_NOW_EPOCH_SEC);
      expect(parseTimestampToEpochSeconds('2026-12-01T10:00:00-05:00')).toBe(FIXED_NOW_EPOCH_SEC);
    });

    it('rejects empty, malformed, millisecond-epoch, or timezone-less timestamps', () => {
      expect(parseTimestampToEpochSeconds('')).toBeNull();
      expect(parseTimestampToEpochSeconds('   ')).toBeNull();
      expect(parseTimestampToEpochSeconds('not-a-timestamp')).toBeNull();
      expect(parseTimestampToEpochSeconds('2026-12-01T15:00:00')).toBeNull();
      expect(parseTimestampToEpochSeconds(String(FIXED_NOW_MS))).toBeNull(); // 13 digits (ms)
      expect(parseTimestampToEpochSeconds('2026-99-99T99:99:99Z')).toBeNull();
    });
  });

  describe('validateAntiReplayWindow', () => {
    it('accepts timestamps inside ±300s boundary (exact boundaries inclusive)', () => {
      const exactPast = String(FIXED_NOW_EPOCH_SEC - ANTI_REPLAY_WINDOW_SECONDS);
      const exactFuture = String(FIXED_NOW_EPOCH_SEC + ANTI_REPLAY_WINDOW_SECONDS);

      expect(validateAntiReplayWindow(exactPast, FIXED_NOW_MS).valid).toBe(true);
      expect(validateAntiReplayWindow(exactFuture, FIXED_NOW_MS).valid).toBe(true);
      expect(validateAntiReplayWindow('2026-12-01T15:00:00Z', FIXED_NOW_MS).valid).toBe(true);
    });

    it('rejects timestamps older than -300s or newer than +300s', () => {
      const tooOld = String(FIXED_NOW_EPOCH_SEC - ANTI_REPLAY_WINDOW_SECONDS - 1);
      const tooFuture = String(FIXED_NOW_EPOCH_SEC + ANTI_REPLAY_WINDOW_SECONDS + 1);

      const oldRes = validateAntiReplayWindow(tooOld, FIXED_NOW_MS);
      expect(oldRes.valid).toBe(false);
      expect(oldRes.reason).toBe('TIMESTAMP_OUT_OF_WINDOW');

      const futureRes = validateAntiReplayWindow(tooFuture, FIXED_NOW_MS);
      expect(futureRes.valid).toBe(false);
      expect(futureRes.reason).toBe('TIMESTAMP_OUT_OF_WINDOW');
    });

    it('returns INVALID_TIMESTAMP_FORMAT when timestamp cannot be parsed', () => {
      const result = validateAntiReplayWindow('invalid', FIXED_NOW_MS);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('INVALID_TIMESTAMP_FORMAT');
    });

    it('uses system clock deterministically via fake timers when nowMs is omitted', () => {
      jest.useFakeTimers();
      try {
        jest.setSystemTime(FIXED_NOW_MS);
        const result = validateAntiReplayWindow(String(FIXED_NOW_EPOCH_SEC));
        expect(result.valid).toBe(true);
        expect(result.driftSeconds).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('buildCanonicalString & verifyHmacSignature', () => {
    it('builds canonical string with uppercased method, stripped query string, and exact rawBody', () => {
      const canonical = buildCanonicalString({
        timestamp: String(FIXED_NOW_EPOCH_SEC),
        method: 'post',
        requestPath: '/v1/compensations?ignored=1',
        rawBody: '{"a":1}',
      });

      expect(canonical).toBe(`${FIXED_NOW_EPOCH_SEC}.POST./v1/compensations.{"a":1}`);
    });

    it('verifies valid HMAC-SHA256 signatures in constant time (case-insensitive hex)', () => {
      const input = {
        timestamp: String(FIXED_NOW_EPOCH_SEC),
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: '{"external_order_id":"ORD-1"}',
      };
      const signature = computeHmacSignature(SECRET, input);

      expect(verifyHmacSignature(signature, SECRET, input)).toBe(true);
      expect(verifyHmacSignature(signature.toUpperCase(), SECRET, input)).toBe(true);
    });

    it('rejects tampered signature, tampered body, wrong secret, or non-64-hex length without throwing', () => {
      const input = {
        timestamp: String(FIXED_NOW_EPOCH_SEC),
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: '{"external_order_id":"ORD-1"}',
      };
      const signature = computeHmacSignature(SECRET, input);

      expect(verifyHmacSignature('0'.repeat(64), SECRET, input)).toBe(false);
      expect(verifyHmacSignature('short', SECRET, input)).toBe(false);
      expect(verifyHmacSignature('g'.repeat(64), SECRET, input)).toBe(false);
      expect(verifyHmacSignature(signature, 'wrong-secret', input)).toBe(false);
      expect(
        verifyHmacSignature(signature, SECRET, {
          ...input,
          rawBody: '{"external_order_id":"ORD-2"}',
        }),
      ).toBe(false);
    });
  });
});
