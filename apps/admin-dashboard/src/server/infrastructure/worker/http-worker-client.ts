import { z } from 'zod';

import {
  type ReprocessRequest,
  type ReprocessResult,
  WORKER_REJECTIONS,
  type WorkerClient,
} from '../../application/ports/worker-client';

const TIMEOUT_MS = 15_000;

const RejectionSchema = z.object({ error: z.enum(WORKER_REJECTIONS) });

/** Only exists inside Google Cloud. It proves to the worker that the panel is calling. */
const IDENTITY_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity';

export interface HttpWorkerClientOptions {
  readonly baseUrl: string;
  readonly auth: 'none' | 'google';
  readonly fetchFn?: typeof fetch;
}

export class HttpWorkerClient implements WorkerClient {
  private readonly origin: string;
  private readonly fetchFn: typeof fetch;

  public constructor(private readonly options: HttpWorkerClientOptions) {
    this.origin = new URL(options.baseUrl).origin;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  public async reprocess(request: ReprocessRequest): Promise<ReprocessResult> {
    try {
      // The same limit covers both calls: the person waits for the sum.
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const response = await this.fetchFn(
        `${this.origin}/admin/dlq-events/${encodeURIComponent(request.failureId)}/reprocess`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await this.identify(signal)) },
          body: JSON.stringify({ operatorEmail: request.operatorEmail, outcome: request.answer }),
          redirect: 'error',
          cache: 'no-store',
          signal,
        },
      );
      if (response.ok) {
        return { kind: 'REPROCESSED' };
      }
      const rejection = RejectionSchema.safeParse(await response.json().catch(() => null));
      if (rejection.success) {
        return { kind: 'REJECTED', reason: rejection.data.error };
      }
      console.error('El worker no pudo reprocesar. Respondió', response.status);
    } catch (error: unknown) {
      console.error('El worker no respondió:', error instanceof Error ? error.message : error);
    }
    return { kind: 'NO_ANSWER' };
  }

  private async identify(signal: AbortSignal): Promise<Readonly<Record<string, string>>> {
    if (this.options.auth === 'none') {
      return {};
    }
    const response = await this.fetchFn(
      `${IDENTITY_URL}?audience=${encodeURIComponent(this.origin)}`,
      { headers: { 'Metadata-Flavor': 'Google' }, cache: 'no-store', signal },
    );
    if (!response.ok) {
      throw new Error(`Google no entregó la identidad del panel (${response.status})`);
    }
    return { Authorization: `Bearer ${await response.text()}` };
  }
}
