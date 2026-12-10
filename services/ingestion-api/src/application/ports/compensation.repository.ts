import type {
  CompensationRecord,
  CreateCompensationInput,
} from '../../domain/entities/compensation';

export interface CompensationIdempotencyKey {
  readonly merchantId: string;
  readonly isTest: boolean;
  readonly externalOrderId: string;
}

export type CompensationInsertResult =
  | { readonly status: 'CREATED'; readonly record: CompensationRecord }
  | { readonly status: 'UNIQUE_VIOLATION' };

export interface CompensationRepository {
  findDefaultActiveProjectId(): Promise<string | null>;
  findByIdempotencyKey(key: CompensationIdempotencyKey): Promise<CompensationRecord | null>;
  insertPending(input: CreateCompensationInput): Promise<CompensationInsertResult>;
  markAsPublished(compensationId: string): Promise<Date | null>;
}
