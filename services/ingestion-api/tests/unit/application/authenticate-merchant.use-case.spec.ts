import type { MerchantAuthRepository } from '../../../src/application/ports/merchant-auth.repository';
import type { SecretDecryptor } from '../../../src/application/ports/secret-decryptor';
import {
  AuthenticateMerchantUseCase,
  type SecurityAuditLogger,
} from '../../../src/application/use-cases/authenticate-merchant.use-case';
import { computeHmacSignature } from '../../../src/domain/crypto/hmac-verifier';
import type { MerchantAuthContext } from '../../../src/domain/entities/merchant-auth';
import { ForbiddenError, UnauthorizedError } from '../../../src/domain/errors/domain-error';

describe('AuthenticateMerchantUseCase (Strict 4-Step Pipeline)', () => {
  const FIXED_NOW_MS = Date.UTC(2026, 11, 1, 15, 0, 0);
  const FIXED_TIMESTAMP = String(Math.floor(FIXED_NOW_MS / 1000));
  const SECRET = 'merchant_hmac_secret_123';
  const RAW_BODY = '{"external_order_id":"ORD-1042"}';

  const activeContext: MerchantAuthContext = {
    apiKeyId: 'key-uuid-1',
    merchantId: 'merchant-uuid-1',
    merchantCode: 'tienda-demo',
    merchantStatus: 'ACTIVE',
    costPerOffsetCop: 500,
    isTest: false,
    secretKeyEncrypted: 'encrypted-secret',
  };

  let merchantAuthRepo: jest.Mocked<MerchantAuthRepository>;
  let secretDecryptor: jest.Mocked<SecretDecryptor>;
  let auditLogger: jest.Mocked<SecurityAuditLogger>;
  let useCase: AuthenticateMerchantUseCase;

  beforeEach(() => {
    merchantAuthRepo = {
      findActiveKeyWithMerchant: jest.fn(),
    };
    secretDecryptor = {
      decrypt: jest.fn(),
    };
    auditLogger = {
      warn: jest.fn(),
    };

    useCase = new AuthenticateMerchantUseCase({
      merchantAuthRepo,
      secretDecryptor,
      nowProvider: () => FIXED_NOW_MS,
      auditLogger,
    });
  });

  function validSignature(overrides?: { timestamp?: string; method?: string; path?: string; rawBody?: string }): string {
    return computeHmacSignature(SECRET, {
      timestamp: overrides?.timestamp ?? FIXED_TIMESTAMP,
      method: overrides?.method ?? 'POST',
      requestPath: overrides?.path ?? '/v1/compensations',
      rawBody: overrides?.rawBody ?? RAW_BODY,
    });
  }

  it('authenticates an ACTIVE merchant with valid timestamp, API key, and HMAC signature', async () => {
    merchantAuthRepo.findActiveKeyWithMerchant.mockResolvedValue(activeContext);
    secretDecryptor.decrypt.mockResolvedValue(SECRET);

    const result = await useCase.execute({
      apiKey: 'sta_live_demo_key_77a90f12c8b34',
      signature: validSignature(),
      timestamp: FIXED_TIMESTAMP,
      method: 'POST',
      requestPath: '/v1/compensations',
      rawBody: RAW_BODY,
    });

    expect(result).toEqual({
      apiKeyId: 'key-uuid-1',
      merchantId: 'merchant-uuid-1',
      merchantCode: 'tienda-demo',
      merchantStatus: 'ACTIVE',
      costPerOffsetCop: 500,
      isTest: false,
    });
    expect(auditLogger.warn).not.toHaveBeenCalled();
  });

  it('rejects missing headers with 401 before touching DB', async () => {
    await expect(
      useCase.execute({
        apiKey: undefined,
        signature: validSignature(),
        timestamp: FIXED_TIMESTAMP,
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: RAW_BODY,
      }),
    ).rejects.toThrow(UnauthorizedError);

    expect(merchantAuthRepo.findActiveKeyWithMerchant).not.toHaveBeenCalled();
    expect(auditLogger.warn).toHaveBeenCalledTimes(1);
  });

  it('Step 1: rejects expired timestamp (>300s) and malformed timestamp with 401 before DB lookup', async () => {
    const expiredTs = String(Math.floor(FIXED_NOW_MS / 1000) - 301);

    await expect(
      useCase.execute({
        apiKey: 'sta_live_demo_key_77a90f12c8b34',
        signature: validSignature({ timestamp: expiredTs }),
        timestamp: expiredTs,
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: RAW_BODY,
      }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'TIMESTAMP_OUT_OF_WINDOW' });

    await expect(
      useCase.execute({
        apiKey: 'sta_live_demo_key_77a90f12c8b34',
        signature: validSignature(),
        timestamp: 'not-valid-ts',
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: RAW_BODY,
      }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_TIMESTAMP_FORMAT' });

    expect(merchantAuthRepo.findActiveKeyWithMerchant).not.toHaveBeenCalled();
    expect(auditLogger.warn).toHaveBeenCalledTimes(2);
  });

  it('uses default Date.now() clock when nowProvider is omitted', async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(FIXED_NOW_MS);
      const defaultClockUseCase = new AuthenticateMerchantUseCase({
        merchantAuthRepo,
        secretDecryptor,
      });
      merchantAuthRepo.findActiveKeyWithMerchant.mockResolvedValue(activeContext);
      secretDecryptor.decrypt.mockResolvedValue(SECRET);

      const auth = await defaultClockUseCase.execute({
        apiKey: 'sta_live_demo_key_77a90f12c8b34',
        signature: validSignature(),
        timestamp: FIXED_TIMESTAMP,
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: RAW_BODY,
      });
      expect(auth.merchantId).toBe('merchant-uuid-1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('Step 2: rejects unknown/inactive/expired API key with 401', async () => {
    merchantAuthRepo.findActiveKeyWithMerchant.mockResolvedValue(null);

    await expect(
      useCase.execute({
        apiKey: 'sta_live_unknown',
        signature: validSignature(),
        timestamp: FIXED_TIMESTAMP,
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: RAW_BODY,
      }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_API_KEY' });

    expect(secretDecryptor.decrypt).not.toHaveBeenCalled();
  });

  it('Step 3: rejects SUSPENDED or INACTIVE merchant with 403 Forbidden BEFORE HMAC verification', async () => {
    merchantAuthRepo.findActiveKeyWithMerchant.mockResolvedValue({
      ...activeContext,
      merchantStatus: 'SUSPENDED',
    });

    await expect(
      useCase.execute({
        apiKey: 'sta_live_demo_key_77a90f12c8b34',
        signature: '0'.repeat(64),
        timestamp: FIXED_TIMESTAMP,
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: RAW_BODY,
      }),
    ).rejects.toThrow(ForbiddenError);

    expect(secretDecryptor.decrypt).not.toHaveBeenCalled();
  });

  it('Step 4: rejects invalid HMAC signature or decrypt failure with 401 Unauthorized', async () => {
    merchantAuthRepo.findActiveKeyWithMerchant.mockResolvedValue(activeContext);
    secretDecryptor.decrypt.mockResolvedValue(SECRET);

    await expect(
      useCase.execute({
        apiKey: 'sta_live_demo_key_77a90f12c8b34',
        signature: 'f'.repeat(64),
        timestamp: FIXED_TIMESTAMP,
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: RAW_BODY,
      }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_SIGNATURE' });

    secretDecryptor.decrypt.mockRejectedValue('non-error-string');

    await expect(
      useCase.execute({
        apiKey: 'sta_live_demo_key_77a90f12c8b34',
        signature: validSignature(),
        timestamp: FIXED_TIMESTAMP,
        method: 'POST',
        requestPath: '/v1/compensations',
        rawBody: RAW_BODY,
      }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_SIGNATURE' });
  });
});
