import {
  validateAntiReplayWindow,
  verifyHmacSignature,
} from '../../domain/crypto/hmac-verifier';
import type { AuthenticatedMerchant } from '../../domain/entities/merchant-auth';
import { ForbiddenError, UnauthorizedError } from '../../domain/errors/domain-error';
import { HmacHeadersSchema } from '../../domain/schemas/headers.schema';
import type { MerchantAuthRepository } from '../ports/merchant-auth.repository';
import type { SecretDecryptor } from '../ports/secret-decryptor';

export interface SecurityAuditLogger {
  warn(context: Record<string, unknown>, message: string): void;
}

export interface AuthenticateMerchantInput {
  readonly apiKey: string | undefined;
  readonly signature: string | undefined;
  readonly timestamp: string | undefined;
  readonly method: string;
  readonly requestPath: string;
  readonly rawBody: string;
}

export interface AuthenticateMerchantDeps {
  readonly merchantAuthRepo: MerchantAuthRepository;
  readonly secretDecryptor: SecretDecryptor;
  readonly nowProvider?: () => number;
  readonly auditLogger?: SecurityAuditLogger;
}

export class AuthenticateMerchantUseCase {
  private readonly merchantAuthRepo: MerchantAuthRepository;
  private readonly secretDecryptor: SecretDecryptor;
  private readonly nowProvider: () => number;
  private readonly auditLogger: SecurityAuditLogger | undefined;

  public constructor(deps: AuthenticateMerchantDeps) {
    this.merchantAuthRepo = deps.merchantAuthRepo;
    this.secretDecryptor = deps.secretDecryptor;
    this.nowProvider = deps.nowProvider ?? (() => Date.now());
    this.auditLogger = deps.auditLogger;
  }

  public async execute(input: AuthenticateMerchantInput): Promise<AuthenticatedMerchant> {
    const headersResult = HmacHeadersSchema.safeParse({
      apiKey: input.apiKey,
      signature: input.signature,
      timestamp: input.timestamp,
    });

    if (!headersResult.success) {
      this.auditLogger?.warn(
        { path: input.requestPath, method: input.method },
        'Authentication rejected: missing required HMAC headers',
      );
      throw new UnauthorizedError(
        'Missing required authentication headers (X-API-Key, X-Signature, X-Timestamp).',
        'MISSING_AUTH_HEADERS',
      );
    }

    const { apiKey, signature, timestamp } = headersResult.data;

    // Step 1: Anti-replay ±300s UTC window check (Constitution Sec 3.2)
    const timestampCheck = validateAntiReplayWindow(timestamp, this.nowProvider());
    if (!timestampCheck.valid) {
      this.auditLogger?.warn(
        {
          path: input.requestPath,
          method: input.method,
          reason: timestampCheck.reason,
          driftSeconds: timestampCheck.driftSeconds,
        },
        'Authentication rejected: timestamp anti-replay violation',
      );
      throw new UnauthorizedError(
        timestampCheck.reason === 'TIMESTAMP_OUT_OF_WINDOW'
          ? 'Request timestamp is outside the allowed ±300s UTC window.'
          : 'Invalid X-Timestamp header format. Expected Unix epoch seconds or ISO-8601 UTC.',
        timestampCheck.reason ?? 'INVALID_TIMESTAMP',
      );
    }

    // Step 2: Active & non-expired API Key lookup
    const merchantContext = await this.merchantAuthRepo.findActiveKeyWithMerchant(apiKey);
    if (merchantContext === null) {
      this.auditLogger?.warn(
        { path: input.requestPath, method: input.method },
        'Authentication rejected: API key not found, inactive, or expired',
      );
      throw new UnauthorizedError('Invalid or expired API key.', 'INVALID_API_KEY');
    }

    // Step 3: Manual merchant status check (SUSPENDED / INACTIVE -> 403 Forbidden)
    if (merchantContext.merchantStatus !== 'ACTIVE') {
      this.auditLogger?.warn(
        {
          merchantId: merchantContext.merchantId,
          merchantCode: merchantContext.merchantCode,
          merchantStatus: merchantContext.merchantStatus,
          path: input.requestPath,
        },
        'Authorization rejected: merchant is not ACTIVE',
      );
      throw new ForbiddenError(
        `Merchant account is currently ${merchantContext.merchantStatus} and cannot process requests.`,
        'MERCHANT_NOT_ACTIVE',
      );
    }

    // Step 4: Decrypt secret & verify HMAC-SHA256 using crypto.timingSafeEqual
    let decryptedSecret: string;
    try {
      decryptedSecret = await this.secretDecryptor.decrypt(merchantContext.secretKeyEncrypted);
    } catch (error: unknown) {
      this.auditLogger?.warn(
        {
          merchantId: merchantContext.merchantId,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        },
        'Authentication rejected: unable to decrypt merchant secret',
      );
      throw new UnauthorizedError('Invalid authentication credentials.', 'INVALID_SIGNATURE');
    }

    const isSignatureValid = verifyHmacSignature(signature, decryptedSecret, {
      timestamp,
      method: input.method,
      requestPath: input.requestPath,
      rawBody: input.rawBody,
    });

    if (!isSignatureValid) {
      this.auditLogger?.warn(
        {
          merchantId: merchantContext.merchantId,
          isTest: merchantContext.isTest,
          path: input.requestPath,
          method: input.method,
        },
        'Authentication rejected: invalid HMAC signature',
      );
      throw new UnauthorizedError('Invalid HMAC signature.', 'INVALID_SIGNATURE');
    }

    return {
      apiKeyId: merchantContext.apiKeyId,
      merchantId: merchantContext.merchantId,
      merchantCode: merchantContext.merchantCode,
      merchantStatus: 'ACTIVE',
      costPerOffsetCop: merchantContext.costPerOffsetCop,
      isTest: merchantContext.isTest,
    };
  }
}
