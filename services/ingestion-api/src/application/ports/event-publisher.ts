import type { CompensationRequestedEvent } from '../../domain/entities/events';

export interface EventPublisher {
  publishCompensationRequested(event: CompensationRequestedEvent): Promise<void>;
}
