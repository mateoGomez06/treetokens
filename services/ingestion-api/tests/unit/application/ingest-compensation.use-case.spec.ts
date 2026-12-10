import type { CompensationRepository } from '../../../src/application/ports/compensation.repository';
import type { EventPublisher } from '../../../src/application/ports/event-publisher';
import {
  type IngestAuditLogger,
  IngestCompensationUseCase,
} from '../../../src/application/use-cases/ingest-compensation.use-case';
import { computePayloadHash } from '../../../src/domain/crypto/canonical-json';
import type {
  CompensationRecord,
  CompensationRequestDto,
} from '../../../src/domain/entities/compensation';
import type { AuthenticatedMerchant } from '../../../src/domain/entities/merchant-auth';
import {
  ConflictError,
  InfrastructureError,
  NoActiveProjectError,
} from '../../../src/domain/errors/domain-error';

describe('IngestCompensationUseCase (Server Cost, Two-Tier Idempotency, Outbox & Concurrency)', () => {
  const merchant: AuthenticatedMerchant = {
    apiKeyId: 'key-1',
    merchantId: 'merchant-1',
    merchantCode: 'tienda-demo',
    merchantStatus: 'ACTIVE',
    costPerOffsetCop: 700,
    isTest: false,
  };

  const dto: CompensationRequestDto = {
    external_order_id: 'ORD-1042',
    amount_customer_cop: 1500,
    bonos_quantity: 3,
    certificate_language: 'es',
    customer: {
      first_name: 'Juan',
      last_name: 'Pérez',
      email: 'juan@correo.com',
      country: 'CO',
    },
  };

  const PUBLISHED_AT = new Date('2026-12-01T15:00:01Z');

  function makeRecord(overrides?: Partial<CompensationRecord>): CompensationRecord {
    return {
      id: 'comp-uuid-1',
      merchantId: merchant.merchantId,
      externalOrderId: dto.external_order_id,
      projectId: 'project-uuid-1',
      bonosQuantity: dto.bonos_quantity,
      amountCustomerCop: dto.amount_customer_cop,
      costMerchantCop: merchant.costPerOffsetCop * dto.bonos_quantity,
      currency: 'COP',
      fxRate: null,
      kgCo2Offset: null,
      status: 'PENDING',
      emailStatus: 'PENDING',
      customerEmail: dto.customer.email,
      customerFirstName: dto.customer.first_name,
      customerLastName: dto.customer.last_name,
      certificateLanguage: dto.certificate_language,
      payloadHash: computePayloadHash(dto),
      requestPayload: dto,
      isTest: merchant.isTest,
      certificateUrl: null,
      publishedAt: null,
      createdAt: new Date('2026-12-01T15:00:00Z'),
      updatedAt: new Date('2026-12-01T15:00:00Z'),
      ...overrides,
    };
  }

  let compensationRepo: jest.Mocked<CompensationRepository>;
  let eventPublisher: jest.Mocked<EventPublisher>;
  let logger: jest.Mocked<IngestAuditLogger>;
  let useCase: IngestCompensationUseCase;

  beforeEach(() => {
    compensationRepo = {
      findDefaultActiveProjectId: jest.fn(),
      findByIdempotencyKey: jest.fn(),
      insertPending: jest.fn(),
      markAsPublished: jest.fn(),
    };
    eventPublisher = {
      publishCompensationRequested: jest.fn(),
    };
    logger = {
      error: jest.fn(),
    };
    useCase = new IngestCompensationUseCase({
      compensationRepo,
      eventPublisher,
      logger,
    });
  });

  it('creates new PENDING compensation computing cost_merchant_cop server-side, publishes event, and marks published_at', async () => {
    const created = makeRecord({ publishedAt: null });
    compensationRepo.findByIdempotencyKey.mockResolvedValue(null);
    compensationRepo.findDefaultActiveProjectId.mockResolvedValue('project-uuid-1');
    compensationRepo.insertPending.mockResolvedValue({ status: 'CREATED', record: created });
    eventPublisher.publishCompensationRequested.mockResolvedValue();
    compensationRepo.markAsPublished.mockResolvedValue(PUBLISHED_AT);

    const result = await useCase.execute(merchant, dto);

    expect(result).toEqual({
      outcome: 'CREATED',
      record: { ...created, publishedAt: PUBLISHED_AT },
    });
    expect(compensationRepo.insertPending).toHaveBeenCalledWith(
      expect.objectContaining({
        merchantId: 'merchant-1',
        projectId: 'project-uuid-1',
        bonosQuantity: 3,
        amountCustomerCop: 1500,
        costMerchantCop: 2100, // 700 * 3 strictly server-side
        isTest: false,
      }),
    );
    expect(eventPublisher.publishCompensationRequested).toHaveBeenCalledWith({
      compensation_id: 'comp-uuid-1',
      merchant_id: 'merchant-1',
      is_test: false,
      external_order_id: 'ORD-1042',
    });
    expect(compensationRepo.markAsPublished).toHaveBeenCalledWith('comp-uuid-1');
  });

  it('returns CREATED without failing HTTP 202 if markAsPublished fails transiently after successful event publish', async () => {
    const created = makeRecord({ publishedAt: null });
    compensationRepo.findByIdempotencyKey.mockResolvedValue(null);
    compensationRepo.findDefaultActiveProjectId.mockResolvedValue('project-uuid-1');
    compensationRepo.insertPending.mockResolvedValue({ status: 'CREATED', record: created });
    eventPublisher.publishCompensationRequested.mockResolvedValue();
    compensationRepo.markAsPublished.mockRejectedValueOnce(new Error('DB transient timeout'));

    const result = await useCase.execute(merchant, dto);

    expect(result).toEqual({ outcome: 'CREATED', record: created });
    expect(logger.error).toHaveBeenCalledTimes(1);

    // Also covers non-Error thrown and null return from markAsPublished
    compensationRepo.markAsPublished.mockRejectedValueOnce('raw-mark-error');
    const result2 = await useCase.execute(merchant, dto);
    expect(result2.outcome).toBe('CREATED');
    expect(logger.error).toHaveBeenCalledTimes(2);

    compensationRepo.markAsPublished.mockResolvedValueOnce(null);
    const result3 = await useCase.execute(merchant, dto);
    expect(result3.record.publishedAt).toBeNull();
  });

  it('returns IDEMPOTENT_REPLAY (200 OK) without re-publishing when existing order already has publishedAt !== null', async () => {
    const existing = makeRecord({ publishedAt: PUBLISHED_AT });
    compensationRepo.findByIdempotencyKey.mockResolvedValue(existing);

    const result = await useCase.execute(merchant, dto);

    expect(result).toEqual({ outcome: 'IDEMPOTENT_REPLAY', record: existing });
    expect(compensationRepo.insertPending).not.toHaveBeenCalled();
    expect(eventPublisher.publishCompensationRequested).not.toHaveBeenCalled();
    expect(compensationRepo.markAsPublished).not.toHaveBeenCalled();
  });

  it('returns IDEMPOTENT_REPLAY without re-publishing when existing order is no longer PENDING (e.g., COMPLETED)', async () => {
    const existing = makeRecord({ status: 'COMPLETED', publishedAt: null });
    compensationRepo.findByIdempotencyKey.mockResolvedValue(existing);

    const result = await useCase.execute(merchant, dto);

    expect(result).toEqual({ outcome: 'IDEMPOTENT_REPLAY', record: existing });
    expect(eventPublisher.publishCompensationRequested).not.toHaveBeenCalled();
  });

  it('Outbox self-healing: re-publishes event and marks published_at on IDEMPOTENT_REPLAY when status === PENDING && publishedAt === null', async () => {
    const unpublishedPending = makeRecord({ status: 'PENDING', publishedAt: null });
    compensationRepo.findByIdempotencyKey.mockResolvedValue(unpublishedPending);
    eventPublisher.publishCompensationRequested.mockResolvedValue();
    compensationRepo.markAsPublished.mockResolvedValue(PUBLISHED_AT);

    const result = await useCase.execute(merchant, dto);

    expect(result).toEqual({
      outcome: 'IDEMPOTENT_REPLAY',
      record: { ...unpublishedPending, publishedAt: PUBLISHED_AT },
    });
    expect(eventPublisher.publishCompensationRequested).toHaveBeenCalledWith({
      compensation_id: 'comp-uuid-1',
      merchant_id: 'merchant-1',
      is_test: false,
      external_order_id: 'ORD-1042',
    });
    expect(compensationRepo.markAsPublished).toHaveBeenCalledWith('comp-uuid-1');
  });

  it('Outbox self-healing: throws 503 EVENT_PUBLISH_FAILED if re-publish fails on IDEMPOTENT_REPLAY with publishedAt === null', async () => {
    const unpublishedPending = makeRecord({ status: 'PENDING', publishedAt: null });
    compensationRepo.findByIdempotencyKey.mockResolvedValue(unpublishedPending);
    eventPublisher.publishCompensationRequested.mockRejectedValue(new Error('PubSub still down'));

    await expect(useCase.execute(merchant, dto)).rejects.toMatchObject({
      statusCode: 503,
      code: 'EVENT_PUBLISH_FAILED',
    });
    expect(compensationRepo.markAsPublished).not.toHaveBeenCalled();
  });

  it('throws ConflictError (409) when order exists with a different payload_hash', async () => {
    const existing = makeRecord({ payloadHash: 'different-hash', publishedAt: PUBLISHED_AT });
    compensationRepo.findByIdempotencyKey.mockResolvedValue(existing);

    await expect(useCase.execute(merchant, dto)).rejects.toThrow(ConflictError);
    expect(compensationRepo.insertPending).not.toHaveBeenCalled();
  });

  it('handles concurrent UNIQUE_VIOLATION (23505) resolving to IDEMPOTENT_REPLAY when hashes match and already published', async () => {
    const concurrentExisting = makeRecord({ publishedAt: PUBLISHED_AT });
    compensationRepo.findByIdempotencyKey
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(concurrentExisting);
    compensationRepo.findDefaultActiveProjectId.mockResolvedValue('project-uuid-1');
    compensationRepo.insertPending.mockResolvedValue({ status: 'UNIQUE_VIOLATION' });

    const result = await useCase.execute(merchant, dto);

    expect(result).toEqual({ outcome: 'IDEMPOTENT_REPLAY', record: concurrentExisting });
    expect(eventPublisher.publishCompensationRequested).not.toHaveBeenCalled();
  });

  it('handles concurrent UNIQUE_VIOLATION (23505) throwing ConflictError (409) when hashes differ', async () => {
    const concurrentExisting = makeRecord({ payloadHash: 'other-hash', publishedAt: PUBLISHED_AT });
    compensationRepo.findByIdempotencyKey
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(concurrentExisting);
    compensationRepo.findDefaultActiveProjectId.mockResolvedValue('project-uuid-1');
    compensationRepo.insertPending.mockResolvedValue({ status: 'UNIQUE_VIOLATION' });

    await expect(useCase.execute(merchant, dto)).rejects.toThrow(ConflictError);
  });

  it('throws NoActiveProjectError (503) when no active project exists in catalog', async () => {
    compensationRepo.findByIdempotencyKey.mockResolvedValue(null);
    compensationRepo.findDefaultActiveProjectId.mockResolvedValue(null);

    await expect(useCase.execute(merchant, dto)).rejects.toThrow(NoActiveProjectError);
  });

  it('logs and throws recoverable InfrastructureError (503) when event publishing fails after insert', async () => {
    const created = makeRecord({ publishedAt: null });
    compensationRepo.findByIdempotencyKey.mockResolvedValue(null);
    compensationRepo.findDefaultActiveProjectId.mockResolvedValue('project-uuid-1');
    compensationRepo.insertPending.mockResolvedValue({ status: 'CREATED', record: created });
    eventPublisher.publishCompensationRequested.mockRejectedValueOnce(new Error('PubSub timeout'));

    await expect(useCase.execute(merchant, dto)).rejects.toThrow(InfrastructureError);
    expect(logger.error).toHaveBeenCalledTimes(1);

    eventPublisher.publishCompensationRequested.mockRejectedValueOnce('raw-string-error');
    await expect(useCase.execute(merchant, dto)).rejects.toThrow(InfrastructureError);
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it('throws InfrastructureError when cost calculation overflows safe integer or concurrent lookup disappears', async () => {
    compensationRepo.findByIdempotencyKey.mockResolvedValue(null);

    await expect(
      useCase.execute(
        { ...merchant, costPerOffsetCop: Number.MAX_SAFE_INTEGER },
        { ...dto, bonos_quantity: 2 },
      ),
    ).rejects.toMatchObject({ statusCode: 500, code: 'COST_CALCULATION_OVERFLOW' });

    compensationRepo.findByIdempotencyKey.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    compensationRepo.findDefaultActiveProjectId.mockResolvedValue('project-uuid-1');
    compensationRepo.insertPending.mockResolvedValue({ status: 'UNIQUE_VIOLATION' });

    await expect(useCase.execute(merchant, dto)).rejects.toMatchObject({
      statusCode: 503,
      code: 'IDEMPOTENCY_RESOLUTION_FAILED',
    });
  });
});
