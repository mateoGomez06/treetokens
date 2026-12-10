import type { EventPublisher } from '../../application/ports/event-publisher';
import type { CompensationRequestedEvent } from '../../domain/entities/events';

export interface StructuredEventLogger {
  info(context: Record<string, unknown>, message: string): void;
}

export interface PublishedEventEnvelope {
  readonly event: CompensationRequestedEvent;
  readonly publishedAt: string;
}

/**
 * Local in-memory & structured log EventPublisher for development and automated testing
 * without requiring GCP credentials or Pub/Sub emulators.
 */
export class LocalEventPublisher implements EventPublisher {
  private readonly logger: StructuredEventLogger | undefined;
  private readonly events: PublishedEventEnvelope[] = [];
  private readonly maxBufferSize: number;

  public constructor(logger?: StructuredEventLogger, maxBufferSize = 1000) {
    this.logger = logger;
    this.maxBufferSize = maxBufferSize;
  }

  public async publishCompensationRequested(event: CompensationRequestedEvent): Promise<void> {
    const envelope: PublishedEventEnvelope = {
      event,
      publishedAt: new Date().toISOString(),
    };

    if (this.events.length >= this.maxBufferSize) {
      this.events.shift();
    }
    this.events.push(envelope);

    this.logger?.info(
      {
        eventType: 'compensation.requested',
        compensation_id: event.compensation_id,
        merchant_id: event.merchant_id,
        is_test: event.is_test,
        external_order_id: event.external_order_id,
      },
      'Published compensation requested event (LocalEventPublisher)',
    );
  }

  public getPublishedEvents(): readonly PublishedEventEnvelope[] {
    return [...this.events];
  }

  public clear(): void {
    this.events.length = 0;
  }
}
