import type { MerchantAuthContext } from '../../domain/entities/merchant-auth';

export interface MerchantAuthRepository {
  findActiveKeyWithMerchant(apiKey: string): Promise<MerchantAuthContext | null>;
}
