import { z } from 'zod';

import { ExternalServiceError } from '../../application/ports/external-service.error';
import type {
  CertificateEmailMessage,
  Mailer,
  SendEmailResult,
} from '../../application/ports/mailer';
import { ERROR_CODES } from '../../domain/entities/dlq-event';
import { sanitizeErrorDetail } from '../../domain/error-detail';
import { type FetchFn, sendRequest } from '../clients/http-client';

const SMTP_EMAIL_URL = 'https://api.brevo.com/v3/smtp/email';
const SMTP_EMAILS_URL = 'https://api.brevo.com/v3/smtp/emails';
const TIMEOUT_MS = 15_000;
const MAX_EMAILS_PER_QUERY = 500;
const CERTIFICATE_TAG = 'treetokens-certificate';

const RETRYABLE_CLIENT_ERRORS: ReadonlySet<number> = new Set([401, 403, 408, 429]);

const SendResponseSchema = z.object({ messageId: z.string().min(1) });

const ErrorResponseSchema = z.object({ code: z.string() });

/** Brevo omits the list when there are no results. */
const EmailListSchema = z.object({
  transactionalEmails: z
    .array(z.object({ messageId: z.string(), tags: z.array(z.string()).nullish() }))
    .default([]),
});

export interface BrevoMailerOptions {
  readonly apiKey: string;
  readonly sender: { readonly name: string; readonly email: string };
  readonly fetchFn?: FetchFn;
}

export class BrevoMailerAdapter implements Mailer {
  private readonly apiKey: string;
  private readonly sender: BrevoMailerOptions['sender'];
  private readonly fetchFn: FetchFn;

  public constructor(options: BrevoMailerOptions) {
    this.apiKey = options.apiKey;
    this.sender = options.sender;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  public async send(message: CertificateEmailMessage): Promise<SendEmailResult> {
    const outcome = await sendRequest(
      this.fetchFn,
      new URL(SMTP_EMAIL_URL),
      {
        method: 'POST',
        headers: { ...this.headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: this.sender,
          to: [{ email: message.to }],
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text,
          // Brevo drops repeated requests with the same key for 15 minutes.
          headers: { IdempotencyKey: message.reference },
          tags: [CERTIFICATE_TAG, message.reference],
        }),
      },
      TIMEOUT_MS,
    );

    if (outcome.kind !== 'RESPONSE') {
      return {
        kind: 'FAILED',
        retryable: true,
        errorCode: ERROR_CODES.BREVO_UNREACHABLE,
        detail: outcome.detail,
      };
    }

    const { status } = outcome;
    if (status >= 200 && status < 300) {
      const parsed = SendResponseSchema.safeParse(outcome.json);
      return { kind: 'SENT', messageId: parsed.success ? parsed.data.messageId : null };
    }

    const error = ErrorResponseSchema.safeParse(outcome.json);
    if (status === 400 && error.success && error.data.code === 'duplicate_request') {
      return { kind: 'SENT', messageId: await this.recoverMessageId(message) };
    }

    return {
      kind: 'FAILED',
      retryable: status >= 500 || RETRYABLE_CLIENT_ERRORS.has(status),
      errorCode: `BREVO_HTTP_${status}`,
      detail: sanitizeErrorDetail(outcome.text),
    };
  }

  public async findSentMessageId(reference: string, to: string): Promise<string | null> {
    const url = new URL(SMTP_EMAILS_URL);
    url.searchParams.set('email', to);
    url.searchParams.set('sort', 'desc');
    url.searchParams.set('limit', String(MAX_EMAILS_PER_QUERY));

    const outcome = await sendRequest(
      this.fetchFn,
      url,
      { method: 'GET', headers: this.headers() },
      TIMEOUT_MS,
    );
    if (outcome.kind !== 'RESPONSE') {
      throw new ExternalServiceError(ERROR_CODES.BREVO_UNREACHABLE, outcome.detail);
    }
    if (outcome.status !== 200) {
      throw new ExternalServiceError(
        `BREVO_HTTP_${outcome.status}`,
        sanitizeErrorDetail(outcome.text),
      );
    }
    const parsed = EmailListSchema.safeParse(outcome.json);
    if (!parsed.success) {
      throw new ExternalServiceError(
        ERROR_CODES.BREVO_INVALID_RESPONSE,
        'The email list does not have the documented format',
      );
    }
    const match = parsed.data.transactionalEmails.find((email) => email.tags?.includes(reference));
    return match?.messageId ?? null;
  }

  /** Brevo already confirmed the earlier send, so a failed lookup does not change the result. */
  private async recoverMessageId(message: CertificateEmailMessage): Promise<string | null> {
    try {
      return await this.findSentMessageId(message.reference, message.to);
    } catch {
      return null;
    }
  }

  private headers(): Record<string, string> {
    return { 'api-key': this.apiKey, Accept: 'application/json' };
  }
}
