export interface CertificateEmailMessage {
  /** Compensation id: idempotency key and tag of the email. */
  readonly reference: string;
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export type SendEmailResult =
  /** The id is null when the provider confirms an earlier send but does not say which one. */
  | { readonly kind: 'SENT'; readonly messageId: string | null }
  | {
      readonly kind: 'FAILED';
      readonly retryable: boolean;
      readonly errorCode: string;
      readonly detail: string;
    };

export interface Mailer {
  send(message: CertificateEmailMessage): Promise<SendEmailResult>;
  /** Id of an email already sent for this reference, or null. @throws ExternalServiceError */
  findSentMessageId(reference: string, to: string): Promise<string | null>;
}
