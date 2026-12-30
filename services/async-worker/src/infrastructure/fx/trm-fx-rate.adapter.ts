import { z } from 'zod';

import type { Clock } from '../../application/ports/clock';
import type { FxRateProvider } from '../../application/ports/fx-rate-provider';
import type { Logger } from '../../application/ports/logger';
import { type FetchFn, sendRequest } from '../clients/http-client';

const TRM_DATASET_URL = 'https://www.datos.gov.co/resource/32sa-8pi3.json';
const TIMEOUT_MS = 10_000;
const MAX_AGE_DAYS = 5;
const DAY_MS = 86_400_000;

/** Colombia has no daylight saving time. */
const BOGOTA_OFFSET_MS = -5 * 3_600_000;

const TrmRowsSchema = z.array(
  z.object({
    valor: z.coerce.number().positive(),
    vigenciahasta: z.string().regex(/^\d{4}-\d{2}-\d{2}/),
  }),
);

interface Trm {
  readonly copPerUsd: number;
  readonly validUntil: string;
}

function daysBetween(fromDate: string, toDate: string): number {
  return (Date.parse(toDate) - Date.parse(fromDate)) / DAY_MS;
}

export interface TrmFxRateOptions {
  readonly clock: Clock;
  readonly logger: Logger;
  readonly fetchFn?: FetchFn;
}

/** Official Colombian exchange rate (TRM), published by the government as open data. */
export class TrmFxRateAdapter implements FxRateProvider {
  private readonly clock: Clock;
  private readonly logger: Logger;
  private readonly fetchFn: FetchFn;
  private latest: Trm | null = null;

  public constructor(options: TrmFxRateOptions) {
    this.clock = options.clock;
    this.logger = options.logger;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  public async getCopPerUsd(): Promise<number | null> {
    const today = this.bogotaDate();
    if (this.latest === null || this.latest.validUntil < today) {
      this.latest = (await this.fetchLatest(today)) ?? this.latest;
    }
    if (this.latest === null || daysBetween(this.latest.validUntil, today) > MAX_AGE_DAYS) {
      return null;
    }
    return this.latest.copPerUsd;
  }

  private bogotaDate(): string {
    return new Date(this.clock.now().getTime() + BOGOTA_OFFSET_MS).toISOString().slice(0, 10);
  }

  private async fetchLatest(today: string): Promise<Trm | null> {
    const url = new URL(TRM_DATASET_URL);
    // The next day's rate is published in advance, so later ones must be left out.
    url.searchParams.set('$where', `vigenciadesde <= '${today}T00:00:00.000'`);
    url.searchParams.set('$order', 'vigenciadesde DESC');
    url.searchParams.set('$limit', '1');

    const outcome = await sendRequest(this.fetchFn, url, { method: 'GET' }, TIMEOUT_MS);
    const parsed = TrmRowsSchema.safeParse(
      outcome.kind === 'RESPONSE' && outcome.status === 200 ? outcome.json : undefined,
    );
    const row = parsed.success ? parsed.data[0] : undefined;
    if (row === undefined) {
      this.logger.warn({ date: today }, 'TRM could not be fetched');
      return null;
    }
    return { copPerUsd: row.valor, validUntil: row.vigenciahasta.slice(0, 10) };
  }
}
