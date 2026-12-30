import type {
  CertificateEmailMessage,
  Mailer,
  SendEmailResult,
} from '../../application/ports/mailer';
import { ExternalServiceError } from '../../application/ports/external-service.error';
import { ERROR_CODES } from '../../domain/entities/dlq-event';

export type MockMailerBehavior =
  | 'OK'
  | 'DOWN'
  | 'REJECTED'
  /** Delivers the email, but the answer never arrives. */
  | 'LOST_RESPONSE';

export class MockMailerAdapter implements Mailer {
  public behavior: MockMailerBehavior = 'OK';
  public lookupDown = false;
  public readonly sent: CertificateEmailMessage[] = [];

  public sentCount(reference: string): number {
    return this.sent.filter((message) => message.reference === reference).length;
  }

  public async send(message: CertificateEmailMessage): Promise<SendEmailResult> {
    switch (this.behavior) {
      case 'OK':
        this.sent.push(message);
        return { kind: 'SENT', messageId: this.messageId(message.reference) };
      case 'LOST_RESPONSE':
        this.sent.push(message);
        return this.failed(true, ERROR_CODES.BREVO_UNREACHABLE);
      case 'DOWN':
        return this.failed(true, 'BREVO_HTTP_503');
      case 'REJECTED':
        return this.failed(false, 'BREVO_HTTP_400');
    }
  }

  public async findSentMessageId(reference: string): Promise<string | null> {
    if (this.lookupDown) {
      throw new ExternalServiceError(ERROR_CODES.BREVO_UNREACHABLE, 'Simulated outage');
    }
    return this.sentCount(reference) > 0 ? this.messageId(reference) : null;
  }

  private messageId(reference: string): string {
    return `<${reference}@mock.invalid>`;
  }

  private failed(retryable: boolean, errorCode: string): SendEmailResult {
    return { kind: 'FAILED', retryable, errorCode, detail: 'Simulated failure' };
  }
}
