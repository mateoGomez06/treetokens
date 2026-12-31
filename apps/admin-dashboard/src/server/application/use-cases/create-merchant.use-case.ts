import { type ApiCredential, createApiCredential } from '../api-credential';
import type { MerchantData, MerchantRepository } from '../ports/merchant.repository';
import type { SecretEncryptor } from '../ports/secret-encryptor';

export type CreateMerchantResult =
  | {
      readonly kind: 'CREATED';
      readonly merchantId: string;
      readonly credentials: readonly ApiCredential[];
    }
  | { readonly kind: 'CODE_TAKEN' };

export class CreateMerchantUseCase {
  public constructor(
    private readonly merchants: MerchantRepository,
    private readonly encryptor: SecretEncryptor,
  ) {}

  public async execute(
    input: MerchantData & { readonly code: string; readonly userId: string },
  ): Promise<CreateMerchantResult> {
    const credentials = [false, true].map((isTest) => createApiCredential(input.code, isTest));
    // Before touching the database: in the cloud, encrypting is a call to another service.
    const stored = await Promise.all(
      credentials.map(async ({ apiKey, secret, isTest }) => ({
        apiKey,
        isTest,
        encryptedSecret: await this.encryptor.encrypt(secret),
      })),
    );
    const merchantId = await this.merchants.create({ ...input, credentials: stored });
    return merchantId === null
      ? { kind: 'CODE_TAKEN' }
      : { kind: 'CREATED', merchantId, credentials };
  }
}
