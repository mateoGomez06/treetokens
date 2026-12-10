import type { CompensationRepository } from '../../../src/application/ports/compensation.repository';
import { GetCompensationStatusUseCase } from '../../../src/application/use-cases/get-compensation-status.use-case';
import type { CompensationRecord } from '../../../src/domain/entities/compensation';
import type { AuthenticatedMerchant } from '../../../src/domain/entities/merchant-auth';
import { NotFoundError } from '../../../src/domain/errors/domain-error';

describe('GetCompensationStatusUseCase', () => {
  const merchant: AuthenticatedMerchant = {
    apiKeyId: 'key-1',
    merchantId: 'merchant-1',
    merchantCode: 'tienda-demo',
    merchantStatus: 'ACTIVE',
    costPerOffsetCop: 500,
    isTest: true,
  };

  let compensationRepo: jest.Mocked<CompensationRepository>;
  let useCase: GetCompensationStatusUseCase;

  beforeEach(() => {
    compensationRepo = {
      findDefaultActiveProjectId: jest.fn(),
      findByIdempotencyKey: jest.fn(),
      insertPending: jest.fn(),
      markAsPublished: jest.fn(),
    };
    useCase = new GetCompensationStatusUseCase(compensationRepo);
  });

  it('returns the compensation filtered strictly by merchantId, isTest, and externalOrderId', async () => {
    const expected: CompensationRecord = {
      id: 'comp-1',
      merchantId: 'merchant-1',
      externalOrderId: 'ORD-55',
      projectId: 'proj-1',
      bonosQuantity: 1,
      amountCustomerCop: 500,
      costMerchantCop: 500,
      currency: 'COP',
      fxRate: null,
      kgCo2Offset: null,
      status: 'PENDING',
      emailStatus: 'PENDING',
      customerEmail: 'a@b.co',
      customerFirstName: 'Ana',
      customerLastName: 'Ruiz',
      certificateLanguage: 'es',
      payloadHash: 'a'.repeat(64),
      requestPayload: {
        external_order_id: 'ORD-55',
        amount_customer_cop: 500,
        bonos_quantity: 1,
        certificate_language: 'es',
        customer: { first_name: 'Ana', last_name: 'Ruiz', email: 'a@b.co' },
      },
      isTest: true,
      certificateUrl: null,
      publishedAt: new Date('2026-12-01T15:00:01Z'),
      createdAt: new Date('2026-12-01T15:00:00Z'),
      updatedAt: new Date('2026-12-01T15:00:00Z'),
    };
    compensationRepo.findByIdempotencyKey.mockResolvedValue(expected);

    const record = await useCase.execute(merchant, 'ORD-55');

    expect(record).toEqual(expected);
    expect(compensationRepo.findByIdempotencyKey).toHaveBeenCalledWith({
      merchantId: 'merchant-1',
      isTest: true,
      externalOrderId: 'ORD-55',
    });
  });

  it('throws NotFoundError (404) when order does not exist in merchant/environment scope', async () => {
    compensationRepo.findByIdempotencyKey.mockResolvedValue(null);

    await expect(useCase.execute(merchant, 'ORD-MISSING')).rejects.toThrow(NotFoundError);
  });
});
