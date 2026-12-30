import { z } from 'zod';

import type { CarbonOffsetProvider } from '../../application/ports/carbon-offset-provider';
import { ExternalServiceError } from '../../application/ports/external-service.error';
import type { Logger } from '../../application/ports/logger';
import { ERROR_CODES } from '../../domain/entities/dlq-event';
import type {
  PurchaseLookupResult,
  PurchaseRequest,
  PurchaseResult,
} from '../../domain/entities/purchase';
import { sanitizeErrorDetail } from '../../domain/error-detail';
import { kgToTons } from '../../domain/offset-calculator';
import { type FetchFn, type HttpOutcome, sendRequest } from '../clients/http-client';

const PURCHASE_TIMEOUT_MS = 60_000;
const QUERY_TIMEOUT_MS = 10_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const CLOCK_SKEW_MS = 5 * 60_000;
const TONS_TOLERANCE = 1e-9;

/** ISO 4217 code for "no currency": used when ClimateTrade does not say which one it charged. */
const UNKNOWN_CURRENCY = 'XXX';

const INSUFFICIENT_BALANCE_PATTERN = /enough available tCO2e/i;
const ISO_TIMESTAMP_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T.+(Z|[+-]\d{2}:?\d{2})$/;

const HttpUrlSchema = z
  .string()
  .url()
  .refine((value) => value.startsWith('https://'));

const PurchaseResponseSchema = z.object({
  id: z.union([z.string().min(1), z.number().int()]).transform(String),
  tx_hashes: z.array(z.string()).catch([]),
  certificate: HttpUrlSchema.nullable().catch(null),
  total_amount: z.coerce.number().nonnegative(),
  currency_token: z.number().int().nullable().catch(null),
});

const TransactionSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  co2_amount: z.coerce.number().nullable().catch(null),
  created: z.string(),
  certificate: HttpUrlSchema.nullable().catch(null),
});

type Transaction = z.infer<typeof TransactionSchema>;

const TransactionPageSchema = z.object({ data: z.array(TransactionSchema) });

const CurrencyTokenSchema = z.object({ code: z.string().regex(/^[A-Z]{3}$/) });

export interface ClimateTradeHttpOptions {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly integrationCode: string;
  readonly logger: Logger;
  readonly fetchFn?: FetchFn;
}

/** Sends documented fields only. See specs/003-async-worker/contracts/climatetrade.contract.md. */
export class ClimateTradeHttpAdapter implements CarbonOffsetProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly integrationCode: string;
  private readonly logger: Logger;
  private readonly fetchFn: FetchFn;
  private readonly currencyCodes = new Map<number, string>();

  public constructor(options: ClimateTradeHttpOptions) {
    this.baseUrl = options.baseUrl;
    this.apiKey = options.apiKey;
    this.integrationCode = options.integrationCode;
    this.logger = options.logger;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  public async purchase(request: PurchaseRequest): Promise<PurchaseResult> {
    const outcome = await sendRequest(
      this.fetchFn,
      new URL('/api/v1/offsets/', this.baseUrl),
      {
        method: 'POST',
        headers: { ...this.headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offsets: [
            {
              co2_amount: kgToTons(request.kgCo2),
              project: request.projectId,
              ...(request.vintageYear === null ? {} : { year: request.vintageYear }),
              integration_code: this.integrationCode,
              extra_data: { language: request.certificateLanguage },
            },
          ],
          ticket_data: {
            email: request.customer.email,
            first_name: request.customer.firstName,
            last_name: request.customer.lastName,
          },
        }),
      },
      PURCHASE_TIMEOUT_MS,
    );

    switch (outcome.kind) {
      case 'NOT_CONNECTED':
        return {
          kind: 'NOT_PURCHASED',
          retryable: true,
          errorCode: ERROR_CODES.CLIMATETRADE_UNREACHABLE,
          detail: outcome.detail,
        };
      case 'NO_ANSWER':
        return {
          kind: 'UNKNOWN',
          errorCode: outcome.timedOut
            ? ERROR_CODES.CLIMATETRADE_TIMEOUT
            : ERROR_CODES.CLIMATETRADE_UNREACHABLE,
          detail: outcome.detail,
        };
      case 'RESPONSE':
        return this.interpretPurchaseResponse(outcome);
    }
  }

  public async findPurchase(
    request: PurchaseRequest,
    requestedAt: Date,
  ): Promise<PurchaseLookupResult> {
    const since = requestedAt.getTime() - CLOCK_SKEW_MS;
    const expectedTons = kgToTons(request.kgCo2);

    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const transactions = await this.fetchTransactions(page);
      if (transactions.length === 0) {
        // An entirely empty list proves nothing: it may just not show purchases made by API (V2).
        return { kind: page === 1 ? 'UNSUPPORTED' : 'NOT_FOUND' };
      }

      for (const transaction of transactions) {
        if (!ISO_TIMESTAMP_WITH_OFFSET.test(transaction.created)) {
          return { kind: 'UNSUPPORTED' };
        }
        if (Date.parse(transaction.created) < since) {
          return { kind: 'NOT_FOUND' };
        }
        const couldBeOurs =
          transaction.co2_amount === null ||
          Math.abs(transaction.co2_amount - expectedTons) < TONS_TOLERANCE;
        if (couldBeOurs) {
          return { kind: 'UNSUPPORTED' };
        }
      }
    }
    return { kind: 'UNSUPPORTED' };
  }

  public async fetchCertificateUrl(txId: string): Promise<string | null> {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const transactions = await this.fetchTransactions(page);
      const match = transactions.find((transaction) => transaction.id === txId);
      if (match !== undefined || transactions.length === 0) {
        return match?.certificate ?? null;
      }
    }
    return null;
  }

  private async interpretPurchaseResponse(
    response: Extract<HttpOutcome, { kind: 'RESPONSE' }>,
  ): Promise<PurchaseResult> {
    const { status } = response;
    const errorCode = `CLIMATETRADE_HTTP_${status}`;
    const detail = sanitizeErrorDetail(response.text);

    if (status >= 200 && status < 300) {
      const parsed = PurchaseResponseSchema.safeParse(response.json);
      if (!parsed.success) {
        return { kind: 'UNKNOWN', errorCode: ERROR_CODES.CLIMATETRADE_INVALID_RESPONSE, detail };
      }
      return {
        kind: 'PURCHASED',
        purchase: {
          txId: parsed.data.id,
          txHashes: parsed.data.tx_hashes,
          certificateUrl: parsed.data.certificate,
          costAmount: parsed.data.total_amount,
          costCurrency: await this.resolveCurrency(parsed.data.currency_token),
        },
      };
    }

    if (status === 401 || status === 403 || status === 429 || status === 503) {
      return { kind: 'NOT_PURCHASED', retryable: true, errorCode, detail };
    }
    if (status >= 400 && status < 500 && status !== 408) {
      return INSUFFICIENT_BALANCE_PATTERN.test(response.text)
        ? {
            kind: 'NOT_PURCHASED',
            retryable: true,
            errorCode: ERROR_CODES.CLIMATETRADE_INSUFFICIENT_BALANCE,
            detail,
          }
        : { kind: 'NOT_PURCHASED', retryable: false, errorCode, detail };
    }
    return { kind: 'UNKNOWN', errorCode, detail };
  }

  /** Most recent first. A page past the end counts as empty. */
  private async fetchTransactions(page: number): Promise<readonly Transaction[]> {
    const url = new URL('/api/v1/transactions/', this.baseUrl);
    url.searchParams.set('integration_code', this.integrationCode);
    url.searchParams.set('ordering', '-created');
    url.searchParams.set('page', String(page));
    url.searchParams.set('page_size', String(PAGE_SIZE));

    const outcome = await this.get(url);
    if (page > 1 && outcome.status === 404) {
      return [];
    }
    if (outcome.status !== 200) {
      throw new ExternalServiceError(
        `CLIMATETRADE_HTTP_${outcome.status}`,
        sanitizeErrorDetail(outcome.text),
      );
    }
    const parsed = TransactionPageSchema.safeParse(outcome.json);
    if (!parsed.success) {
      throw new ExternalServiceError(
        ERROR_CODES.CLIMATETRADE_INVALID_RESPONSE,
        'The transaction list does not have the documented format',
      );
    }
    return parsed.data.data;
  }

  /** The purchase already happened, so a failure here must never turn it into an error. */
  private async resolveCurrency(tokenId: number | null): Promise<string> {
    if (tokenId === null) {
      return UNKNOWN_CURRENCY;
    }
    const known = this.currencyCodes.get(tokenId);
    if (known !== undefined) {
      return known;
    }
    try {
      const outcome = await this.get(new URL(`/api/v1/currency_tokens/${tokenId}/`, this.baseUrl));
      const { code } = CurrencyTokenSchema.parse(outcome.json);
      this.currencyCodes.set(tokenId, code);
      return code;
    } catch {
      this.logger.warn({ currency_token: tokenId }, 'ClimateTrade currency could not be resolved');
      return UNKNOWN_CURRENCY;
    }
  }

  private async get(url: URL): Promise<Extract<HttpOutcome, { kind: 'RESPONSE' }>> {
    const outcome = await sendRequest(
      this.fetchFn,
      url,
      { method: 'GET', headers: this.headers() },
      QUERY_TIMEOUT_MS,
    );
    if (outcome.kind !== 'RESPONSE') {
      throw new ExternalServiceError(ERROR_CODES.CLIMATETRADE_UNREACHABLE, outcome.detail);
    }
    return outcome;
  }

  private headers(): Record<string, string> {
    return { Authorization: `Token ${this.apiKey}`, Accept: 'application/json' };
  }
}
