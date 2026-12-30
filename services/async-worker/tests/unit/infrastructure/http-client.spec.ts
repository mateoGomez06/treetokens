import { sendRequest } from '../../../src/infrastructure/clients/http-client';
import { systemClock } from '../../../src/infrastructure/clients/system-clock';

const url = new URL('https://example.com/');

describe('sendRequest', () => {
  it('reports a timeout as a request without an answer', async () => {
    const neverAnswers: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason);
        });
      });
    // The timer behind AbortSignal.timeout does not keep the process alive on its own.
    const keepAlive = setTimeout(() => {}, 1000);
    await expect(sendRequest(neverAnswers, url, { method: 'GET' }, 10)).resolves.toMatchObject({
      kind: 'NO_ANSWER',
      timedOut: true,
    });
    clearTimeout(keepAlive);
  });

  it('never follows redirects, which could take the credentials elsewhere', async () => {
    const fetchFn = jest.fn<Promise<Response>, Parameters<typeof fetch>>(
      async () => new Response(null, { status: 302 }),
    );
    await expect(sendRequest(fetchFn, url, { method: 'GET' }, 1000)).resolves.toMatchObject({
      kind: 'RESPONSE',
      status: 302,
    });
    expect(fetchFn.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' });
  });

  it('describes failures that carry no network code', async () => {
    const fails: typeof fetch = async () => {
      throw new TypeError('fetch failed', { cause: { code: 42 } });
    };
    await expect(sendRequest(fails, url, { method: 'GET' }, 1000)).resolves.toEqual({
      kind: 'NO_ANSWER',
      timedOut: false,
      detail: 'fetch failed',
    });
  });

  it('has a clock that tells the current time', () => {
    expect(Math.abs(systemClock.now().getTime() - Date.now())).toBeLessThan(1000);
  });
});
