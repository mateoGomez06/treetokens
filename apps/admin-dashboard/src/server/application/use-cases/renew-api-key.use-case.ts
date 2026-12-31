import { type ApiCredential, createApiCredential } from '../api-credential';
import type { KeyRenewal, MerchantRepository } from '../ports/merchant.repository';
import type { SecretEncryptor } from '../ports/secret-encryptor';

export class RenewApiKeyUseCase {
  public constructor(
    private readonly merchants: MerchantRepository,
    private readonly encryptor: SecretEncryptor,
  ) {}

  /** Null when someone else renewed it first: their key is the one the shop will use. */
  public async execute(
    request: Omit<KeyRenewal, 'credential'> & { readonly isTest: boolean },
  ): Promise<ApiCredential | null> {
    const { isTest, ...renewal } = request;
    const merchant = await this.merchants.findById(renewal.merchantId);
    if (merchant === null) {
      return null;
    }
    const credential = createApiCredential(merchant.code, isTest);
    const isRenewed = await this.merchants.renewKey({
      ...renewal,
      credential: {
        apiKey: credential.apiKey,
        encryptedSecret: await this.encryptor.encrypt(credential.secret),
        isTest,
      },
    });
    return isRenewed ? credential : null;
  }
}
