import type { EventPublisher } from '../../application/ports/event-publisher';
import type { CompensationRequestedEvent } from '../../domain/entities/events';

export interface PubSubTopicClient {
  publishMessage(message: {
    readonly data: Buffer;
    readonly attributes?: Readonly<Record<string, string>>;
  }): Promise<string>;
}

export interface PubSubEventPublisherOptions {
  readonly topicName: string;
  readonly topicClient?: PubSubTopicClient | undefined;
}

/**
 * Production-ready Google Cloud Pub/Sub EventPublisher adapter contract.
 * Inject a `@google-cloud/pubsub` Topic instance via `options.topicClient`
 * when running in Google Cloud Run.
 */
export class PubSubEventPublisher implements EventPublisher {
  private readonly topicName: string;
  private readonly topicClient: PubSubTopicClient | undefined;

  public constructor(options: PubSubEventPublisherOptions) {
    if (options.topicName.trim().length === 0) {
      throw new Error('PubSubEventPublisher requires a non-empty GCP_PUBSUB_TOPIC.');
    }
    this.topicName = options.topicName;
    this.topicClient = options.topicClient;
  }

  public async publishCompensationRequested(event: CompensationRequestedEvent): Promise<void> {
    if (this.topicClient === undefined) {
      throw new Error(
        `PubSubEventPublisher for topic '${this.topicName}' requires an initialized @google-cloud/pubsub Topic client.`,
      );
    }

    const payloadBuffer = Buffer.from(JSON.stringify(event), 'utf8');
    await this.topicClient.publishMessage({
      data: payloadBuffer,
      attributes: {
        event_type: 'compensation.requested',
        merchant_id: event.merchant_id,
        is_test: String(event.is_test),
      },
    });
  }
}
