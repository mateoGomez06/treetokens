import type { CompensationRecord } from '../../domain/entities/compensation';
import type { AuthenticatedMerchant } from '../../domain/entities/merchant-auth';
import { NotFoundError } from '../../domain/errors/domain-error';
import type { CompensationRepository } from '../ports/compensation.repository';

export class GetCompensationStatusUseCase {
  private readonly compensationRepo: CompensationRepository;

  public constructor(compensationRepo: CompensationRepository) {
    this.compensationRepo = compensationRepo;
  }

  public async execute(
    merchant: AuthenticatedMerchant,
    externalOrderId: string,
  ): Promise<CompensationRecord> {
    const record = await this.compensationRepo.findByIdempotencyKey({
      merchantId: merchant.merchantId,
      isTest: merchant.isTest,
      externalOrderId,
    });

    if (record === null) {
      throw new NotFoundError(
        `Compensation with external_order_id '${externalOrderId}' was not found.`,
        'COMPENSATION_NOT_FOUND',
      );
    }

    return record;
  }
}
