import { TrmFxRateAdapter } from '../../../src/infrastructure/fx/trm-fx-rate.adapter';
import { FakeClock } from '../helpers/fake-clock';
import { createFakeFetch, jsonResponse, networkError } from '../helpers/fake-fetch';
import { createRecordingLogger } from '../helpers/worker-fixture';

const trm = (valor: string, until: string) =>
  jsonResponse(200, [{ valor, unidad: 'COP', vigenciahasta: `${until}T00:00:00.000` }]);

function createAdapter(now: string, ...replies: Parameters<typeof createFakeFetch>) {
  const clock = new FakeClock(now);
  const { fetchFn, requests } = createFakeFetch(...replies);
  const adapter = new TrmFxRateAdapter({ clock, logger: createRecordingLogger(), fetchFn });
  return { adapter, clock, requests };
}

describe('TrmFxRateAdapter', () => {
  it('asks for the date in Bogotá, not in UTC', async () => {
    const { adapter, requests } = createAdapter('2026-12-31T03:00:00Z', trm('3419.64', '2026-12-30'));
    await expect(adapter.getCopPerUsd()).resolves.toBe(3419.64);
    expect(requests[0]?.url.searchParams.get('$where')).toBe(
      "vigenciadesde <= '2026-12-30T00:00:00.000'",
    );
  });

  it('asks only once while the rate is valid, including weekends', async () => {
    const { adapter, clock, requests } = createAdapter(
      '2026-12-26T15:00:00Z',
      trm('3386.60', '2026-12-28'),
      trm('3400.00', '2026-12-29'),
    );
    await adapter.getCopPerUsd();
    clock.advanceMinutes(2 * 24 * 60);
    await expect(adapter.getCopPerUsd()).resolves.toBe(3386.6);
    expect(requests).toHaveLength(1);

    clock.advanceMinutes(24 * 60);
    await expect(adapter.getCopPerUsd()).resolves.toBe(3400);
    expect(requests).toHaveLength(2);
  });

  it('keeps using the last known rate for up to 5 days', async () => {
    const failures = Array.from({ length: 2 }, () => networkError('ENOTFOUND'));
    const { adapter, clock } = createAdapter(
      '2026-12-24T15:00:00Z',
      trm('3400.00', '2026-12-24'),
      ...failures,
    );
    await adapter.getCopPerUsd();
    clock.advanceMinutes(5 * 24 * 60);
    await expect(adapter.getCopPerUsd()).resolves.toBe(3400);
    clock.advanceMinutes(24 * 60);
    await expect(adapter.getCopPerUsd()).resolves.toBeNull();
  });

  it.each([
    ['an old rate', trm('3300.00', '2026-12-24')],
    ['an HTTP error', jsonResponse(500, [])],
    ['an empty list', jsonResponse(200, [])],
    ['an unknown format', jsonResponse(200, [{ valor: 'abc', vigenciahasta: '2026-12-30' }])],
    ['no connection', networkError('ECONNREFUSED')],
  ])('has no rate with %s', async (_name, reply) => {
    const { adapter } = createAdapter('2026-12-30T15:00:00Z', reply);
    await expect(adapter.getCopPerUsd()).resolves.toBeNull();
  });
});
