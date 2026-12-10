import { computePayloadHash } from '../../domain/crypto/canonical-json';
import type {
  CompensationRecord,
  CompensationRequestDto,
} from '../../domain/entities/compensation';
import type { AuthenticatedMerchant } from '../../domain/entities/merchant-auth';
import {
  ConflictError,
  InfrastructureError,
  NoActiveProjectError,
} from '../../domain/errors/domain-error';
import type { CompensationRepository } from '../ports/compensation.repository';
import type { EventPublisher } from '../ports/event-publisher';

export interface IngestAuditLogger {
  error(context: Record<string, unknown>, message: string): void;
}

export interface IngestCompensationDeps {
  readonly compensationRepo: CompensationRepository;
  readonly eventPublisher: EventPublisher;
  readonly logger?: IngestAuditLogger;
}

export interface IngestCompensationResult {
  readonly outcome: 'CREATED' | 'IDEMPOTENT_REPLAY';
  readonly record: CompensationRecord;
}

export class IngestCompensationUseCase {
  private readonly compensationRepo: CompensationRepository;
  private readonly eventPublisher: EventPublisher;
  private readonly logger: IngestAuditLogger | undefined;

  public constructor(deps: IngestCompensationDeps) {
    this.compensationRepo = deps.compensationRepo;
    this.eventPublisher = deps.eventPublisher;
    this.logger = deps.logger;
  }

  public async execute(
    merchant: AuthenticatedMerchant,
    payload: CompensationRequestDto,
  ): Promise<IngestCompensationResult> {
    const payloadHash = computePayloadHash(payload);
    const idempotencyKey = {
      merchantId: merchant.merchantId,
      isTest: merchant.isTest,
      externalOrderId: payload.external_order_id,
    };

    // Layer 1 Idempotency Pre-Check
    const existing = await this.compensationRepo.findByIdempotencyKey(idempotencyKey);
    if (existing !== null) {
      return this.resolveExistingOrder(existing, payloadHash);
    }

    // Server-side cost calculation (never trusted from client)
    const costMerchantCop = merchant.costPerOffsetCop * payload.bonos_quantity;
    if (!Number.isSafeInteger(costMerchantCop) || costMerchantCop < 0) {
      throw new InfrastructureError(
        'Computed merchant cost exceeds safe integer range.',
        'COST_CALCULATION_OVERFLOW',
        500,
      );
    }

    // Resolve default active carbon project
    const projectId = await this.compensationRepo.findDefaultActiveProjectId();
    if (projectId === null) {
      throw new NoActiveProjectError();
    }

    // Persist new PENDING compensation (fx_rate = NULL, kg_co2_offset = NULL per Law III)
    const insertResult = await this.compensationRepo.insertPending({
      merchantId: merchant.merchantId,
      externalOrderId: payload.external_order_id,
      projectId,
      bonosQuantity: payload.bonos_quantity,
      amountCustomerCop: payload.amount_customer_cop,
      costMerchantCop,
      customerEmail: payload.customer.email,
      customerFirstName: payload.customer.first_name,
      customerLastName: payload.customer.last_name,
      certificateLanguage: payload.certificate_language,
      payloadHash,
      requestPayload: payload,
      isTest: merchant.isTest,
    });

    // Concurrency / Race-condition recovery on PG unique_violation (23505)
    if (insertResult.status === 'UNIQUE_VIOLATION') {
      const concurrentExisting = await this.compensationRepo.findByIdempotencyKey(idempotencyKey);
      if (concurrentExisting === null) {
        throw new InfrastructureError(
          'Concurrent order conflict could not be resolved.',
          'IDEMPOTENCY_RESOLUTION_FAILED',
          503,
        );
      }
      return this.resolveExistingOrder(concurrentExisting, payloadHash);
    }

    const publishedRecord = await this.publishAndMarkOutbox(insertResult.record);

    return {
      outcome: 'CREATED',
      record: publishedRecord,
    };
  }

  private async resolveExistingOrder(
    existing: CompensationRecord,
    incomingPayloadHash: string,
  ): Promise<IngestCompensationResult> {
    if (existing.payloadHash !== incomingPayloadHash) {
      throw new ConflictError(
        'An order with this external_order_id already exists with a different payload.',
        'CONFLICT_PAYLOAD_MISMATCH',
      );
    }

    // Outbox self-healing: if previously persisted as PENDING but never published (publishedAt === null),
    // re-attempt event dispatch and mark published_at before returning 200 OK.
    if (existing.status === 'PENDING' && existing.publishedAt === null) {
      const healedRecord = await this.publishAndMarkOutbox(existing);
      return {
        outcome: 'IDEMPOTENT_REPLAY',
        record: healedRecord,
      };
    }

    return {
      outcome: 'IDEMPOTENT_REPLAY',
      record: existing,
    };
  }

  private async publishAndMarkOutbox(record: CompensationRecord): Promise<CompensationRecord> {
    try {
      await this.eventPublisher.publishCompensationRequested({
        compensation_id: record.id,
        merchant_id: record.merchantId,
        is_test: record.isTest,
        external_order_id: record.externalOrderId,
      });
    } catch (error: unknown) {
      this.logger?.error(
        {
          compensationId: record.id,
          merchantId: record.merchantId,
          isTest: record.isTest,
          externalOrderId: record.externalOrderId,
          errorMessage: error instanceof Error ? error.message : 'Unknown publish error',
        },
        'Failed to publish compensation requested event after persistence',
      );
      throw new InfrastructureError(
        'Compensation persisted but event dispatch failed transiently. Please retry safely.',
        'EVENT_PUBLISH_FAILED',
        503,
      );
    }

    try {
      const publishedAt = await this.compensationRepo.markAsPublished(record.id);
      return publishedAt !== null ? { ...record, publishedAt } : record;
    } catch (error: unknown) {
      // Event is already published and the Worker is idempotent; log failure without breaking HTTP 202/200.
      this.logger?.error(
        {
          compensationId: record.id,
          merchantId: record.merchantId,
          isTest: record.isTest,
          externalOrderId: record.externalOrderId,
          errorMessage: error instanceof Error ? error.message : 'Unknown markAsPublished error',
        },
        'Warning: event published successfully but failed to update compensations.published_at',
      );
      return record;
    }
  }
}
