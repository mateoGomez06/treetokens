import type { PurchaseRequest } from '../../../src/domain/entities/purchase';
import { ClimateTradeHttpAdapter } from '../../../src/infrastructure/climatetrade/climatetrade-http.adapter';
import { createFakeFetch, jsonResponse, networkError } from '../helpers/fake-fetch';
import { createRecordingLogger } from '../helpers/worker-fixture';

const API_KEY = 'secret-api-key';

const request: PurchaseRequest = {
  reference: '0198f7a0-0000-7000-8000-000000000001',
  projectId: 774,
  vintageYear: 2019,
  kgCo2: 30,
  certificateLanguage: 'es',
  customer: { firstName: 'María', lastName: 'Gómez', email: 'pruebas@example.com' },
};

const purchased = {
  id: 981,
  tx_hashes: ['0xabc'],
  certificate: 'https://files.example.com/981.pdf',
  total_amount: 0.1518,
  currency_token: 4,
  user: 1,
};

function createAdapter(...replies: Parameters<typeof createFakeFetch>) {
  const { fetchFn, requests } = createFakeFetch(...replies);
  const logger = createRecordingLogger();
  const adapter = new ClimateTradeHttpAdapter({
    baseUrl: 'https://pre.backend.climatetrade.com',
    apiKey: API_KEY,
    integrationCode: 'prueba',
    logger,
    fetchFn,
  });
  return { adapter, requests, logger };
}

describe('ClimateTradeHttpAdapter.purchase', () => {
  it('sends documented fields only, with the amount in tons', async () => {
    const { adapter, requests } = createAdapter(
      jsonResponse(201, purchased),
      jsonResponse(200, { id: 4, code: 'USD', symbol: '$' }),
    );

    await expect(adapter.purchase(request)).resolves.toEqual({
      kind: 'PURCHASED',
      purchase: {
        txId: '981',
        txHashes: ['0xabc'],
        certificateUrl: 'https://files.example.com/981.pdf',
        costAmount: 0.1518,
        costCurrency: 'USD',
      },
    });

    expect(requests[0]).toMatchObject({
      method: 'POST',
      headers: { authorization: `Token ${API_KEY}` },
      body: {
        offsets: [
          {
            co2_amount: 0.03,
            project: 774,
            year: 2019,
            integration_code: 'prueba',
            extra_data: { language: 'es' },
          },
        ],
        ticket_data: { email: 'pruebas@example.com', first_name: 'María', last_name: 'Gómez' },
      },
    });
    expect(requests[0]?.url.toString()).toBe('https://pre.backend.climatetrade.com/api/v1/offsets/');
    expect(JSON.stringify(requests[0]?.body)).not.toContain(request.reference);
  });

  it('leaves the year out for projects that do not sell by year', async () => {
    const { adapter, requests } = createAdapter(jsonResponse(400, {}));
    await adapter.purchase({ ...request, vintageYear: null });
    expect(JSON.stringify(requests[0]?.body)).not.toContain('year');
  });

  it('asks for each currency only once', async () => {
    const { adapter, requests } = createAdapter(
      jsonResponse(201, purchased),
      jsonResponse(200, { code: 'USD' }),
      jsonResponse(201, { ...purchased, id: 982 }),
    );
    await adapter.purchase(request);
    await expect(adapter.purchase(request)).resolves.toMatchObject({
      purchase: { txId: '982', costCurrency: 'USD' },
    });
    expect(requests).toHaveLength(3);
  });

  it.each([
    ['fails', networkError('ECONNRESET')],
    ['has another format', jsonResponse(200, { code: 'dollars' })],
  ])('keeps the purchase when the currency lookup %s', async (_name, reply) => {
    const { adapter, logger } = createAdapter(jsonResponse(201, purchased), reply);
    await expect(adapter.purchase(request)).resolves.toMatchObject({
      kind: 'PURCHASED',
      purchase: { txId: '981', costCurrency: 'XXX' },
    });
    expect(logger.entries).toHaveLength(1);
  });

  it('keeps the purchase when only optional fields are missing', async () => {
    const { adapter } = createAdapter(jsonResponse(201, { id: 'a-1', total_amount: '0.05' }));
    await expect(adapter.purchase(request)).resolves.toEqual({
      kind: 'PURCHASED',
      purchase: {
        txId: 'a-1',
        txHashes: [],
        certificateUrl: null,
        costAmount: 0.05,
        costCurrency: 'XXX',
      },
    });
  });

  it('discards a certificate link that is not https', async () => {
    const { adapter } = createAdapter(
      jsonResponse(201, { ...purchased, certificate: 'javascript:alert(1)', currency_token: null }),
    );
    await expect(adapter.purchase(request)).resolves.toMatchObject({
      purchase: { certificateUrl: null },
    });
  });

  describe('classification of failures (research.md, section 3)', () => {
    it.each(['ENOTFOUND', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED'])(
      '%s never reached ClimateTrade: retry',
      async (code) => {
        const { adapter } = createAdapter(networkError(code));
        await expect(adapter.purchase(request)).resolves.toMatchObject({
          kind: 'NOT_PURCHASED',
          retryable: true,
          errorCode: 'CLIMATETRADE_UNREACHABLE',
        });
      },
    );

    it.each([401, 403, 429, 503])('%i was not processed: retry', async (status) => {
      const { adapter } = createAdapter(jsonResponse(status, { detail: 'no' }));
      await expect(adapter.purchase(request)).resolves.toMatchObject({
        kind: 'NOT_PURCHASED',
        retryable: true,
        errorCode: `CLIMATETRADE_HTTP_${status}`,
      });
    });

    it('insufficient balance: retry with its own code', async () => {
      const { adapter } = createAdapter(
        jsonResponse(400, {
          offsets: ["The selected project doesn't have enough available tCO2e"],
        }),
      );
      await expect(adapter.purchase(request)).resolves.toMatchObject({
        kind: 'NOT_PURCHASED',
        retryable: true,
        errorCode: 'CLIMATETRADE_INSUFFICIENT_BALANCE',
      });
    });

    it.each([400, 404, 422])('%i is a definitive rejection', async (status) => {
      const { adapter } = createAdapter(jsonResponse(status, { project: ['Invalid project'] }));
      await expect(adapter.purchase(request)).resolves.toMatchObject({
        kind: 'NOT_PURCHASED',
        retryable: false,
        errorCode: `CLIMATETRADE_HTTP_${status}`,
      });
    });

    it.each([302, 408, 500, 502, 504])('%i is uncertain', async (status) => {
      const { adapter } = createAdapter(new Response('<html>error</html>', { status }));
      await expect(adapter.purchase(request)).resolves.toMatchObject({
        kind: 'UNKNOWN',
        errorCode: `CLIMATETRADE_HTTP_${status}`,
      });
    });

    it('a dropped connection is uncertain', async () => {
      const { adapter } = createAdapter(networkError('ECONNRESET'));
      await expect(adapter.purchase(request)).resolves.toMatchObject({ kind: 'UNKNOWN' });
    });

    it.each([
      ['is not JSON', new Response('ok', { status: 201 })],
      ['has no id', jsonResponse(201, { total_amount: 1 })],
      ['has no cost', jsonResponse(201, { id: 1 })],
    ])('a successful answer that %s is uncertain', async (_name, reply) => {
      const { adapter } = createAdapter(reply);
      await expect(adapter.purchase(request)).resolves.toMatchObject({
        kind: 'UNKNOWN',
        errorCode: 'CLIMATETRADE_INVALID_RESPONSE',
      });
    });

    it('stores neither emails nor the key in the detail', async () => {
      const { adapter } = createAdapter(
        jsonResponse(400, { ticket_data: ['pruebas@example.com is not valid'] }),
      );
      const result = await adapter.purchase(request);
      expect(JSON.stringify(result)).not.toMatch(/pruebas@example\.com|secret-api-key/);
    });
  });
});

describe('ClimateTradeHttpAdapter.findPurchase', () => {
  const requestedAt = new Date('2026-12-30T15:00:00Z');
  const transaction = (created: string, co2Amount: number | null, id = 1) => ({
    id,
    created,
    co2_amount: co2Amount,
    certificate: null,
  });

  it('confirms there was no purchase when none matches since then', async () => {
    const { adapter, requests } = createAdapter(
      jsonResponse(200, {
        data: [
          transaction('2026-12-30T15:00:30Z', 0.01),
          transaction('2026-12-29T10:00:00+00:00', 0.03),
        ],
      }),
    );
    await expect(adapter.findPurchase(request, requestedAt)).resolves.toEqual({ kind: 'NOT_FOUND' });
    expect(requests[0]?.url.searchParams.get('integration_code')).toBe('prueba');
    expect(requests[0]?.url.searchParams.get('ordering')).toBe('-created');
  });

  it('reaches the end of the list through its pages', async () => {
    const { adapter, requests } = createAdapter(
      jsonResponse(200, { data: [transaction('2026-12-30T15:00:30Z', 0.01)] }),
      jsonResponse(404, { detail: 'Invalid page' }),
    );
    await expect(adapter.findPurchase(request, requestedAt)).resolves.toEqual({ kind: 'NOT_FOUND' });
    expect(requests[1]?.url.searchParams.get('page')).toBe('2');
  });

  it.each([
    ['one has the same amount', [transaction('2026-12-30T15:00:30Z', 0.03)]],
    ['one has no amount', [transaction('2026-12-30T15:00:30Z', null)]],
    ['the date has no time zone', [transaction('30/12/2026 15:00', 0.01)]],
    ['the list is empty, which proves nothing', []],
  ])('asks a person when %s', async (_name, data) => {
    const { adapter } = createAdapter(jsonResponse(200, { data }));
    await expect(adapter.findPurchase(request, requestedAt)).resolves.toEqual({ kind: 'UNSUPPORTED' });
  });

  it('asks a person when the list never ends', async () => {
    const page = () => jsonResponse(200, { data: [transaction('2026-12-30T15:00:30Z', 0.01)] });
    const { adapter, requests } = createAdapter(...Array.from({ length: 10 }, () => page));
    await expect(adapter.findPurchase(request, requestedAt)).resolves.toEqual({ kind: 'UNSUPPORTED' });
    expect(requests).toHaveLength(10);
  });

  it.each([
    ['an HTTP error', jsonResponse(500, {}), 'CLIMATETRADE_HTTP_500'],
    ['no connection', networkError('ENOTFOUND'), 'CLIMATETRADE_UNREACHABLE'],
    ['an unknown format', jsonResponse(200, { results: [] }), 'CLIMATETRADE_INVALID_RESPONSE'],
  ])('fails without an answer on %s', async (_name, reply, code) => {
    const { adapter } = createAdapter(reply);
    await expect(adapter.findPurchase(request, requestedAt)).rejects.toMatchObject({ code });
  });
});

describe('ClimateTradeHttpAdapter.fetchCertificateUrl', () => {
  const page = (id: number, certificate: string | null) =>
    jsonResponse(200, { data: [{ id, created: '2026-12-30T15:00:00Z', co2_amount: 0.01, certificate }] });

  it('finds the certificate of the purchase in later pages', async () => {
    const { adapter } = createAdapter(page(5, null), page(4, 'https://files.example.com/4.pdf'));
    await expect(adapter.fetchCertificateUrl('4')).resolves.toBe('https://files.example.com/4.pdf');
  });

  it.each([
    ['is not ready', [page(4, null)]],
    ['is not in the list', [page(5, null), jsonResponse(200, { data: [] })]],
    ['is beyond the last page read', Array.from({ length: 10 }, () => () => page(5, null))],
  ])('returns null when it %s', async (_name, replies) => {
    const { adapter } = createAdapter(...replies);
    await expect(adapter.fetchCertificateUrl('4')).resolves.toBeNull();
  });
});
