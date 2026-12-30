import { BrevoMailerAdapter } from '../../../src/infrastructure/email/brevo-mailer.adapter';
import { createFakeFetch, jsonResponse, networkError } from '../helpers/fake-fetch';

const message = {
  reference: '0198f7a0-0000-7000-8000-000000000001',
  to: 'pruebas@example.com',
  subject: '[PRUEBA] Tu certificado',
  html: '<p>Hola</p>',
  text: 'Hola',
};

const listed = {
  count: 2,
  transactionalEmails: [
    { messageId: '<other@brevo>', tags: ['treetokens-certificate', 'other'] },
    { messageId: '<ours@brevo>', tags: ['treetokens-certificate', message.reference] },
    { messageId: '<untagged@brevo>' },
  ],
};

function createAdapter(...replies: Parameters<typeof createFakeFetch>) {
  const { fetchFn, requests } = createFakeFetch(...replies);
  const adapter = new BrevoMailerAdapter({
    apiKey: 'secret-api-key',
    sender: { name: 'Saving The Amazon', email: 'no-reply@example.com' },
    fetchFn,
  });
  return { adapter, requests };
}

describe('BrevoMailerAdapter.send', () => {
  it('sends the email with its idempotency key and tag', async () => {
    const { adapter, requests } = createAdapter(jsonResponse(201, { messageId: '<ours@brevo>' }));

    await expect(adapter.send(message)).resolves.toEqual({ kind: 'SENT', messageId: '<ours@brevo>' });
    expect(requests).toEqual([
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'api-key': 'secret-api-key' }),
        body: {
          sender: { name: 'Saving The Amazon', email: 'no-reply@example.com' },
          to: [{ email: 'pruebas@example.com' }],
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text,
          headers: { IdempotencyKey: message.reference },
          tags: ['treetokens-certificate', message.reference],
        },
      }),
    ]);
  });

  it('counts an accepted email as sent even without its id', async () => {
    const { adapter } = createAdapter(jsonResponse(201, {}));
    await expect(adapter.send(message)).resolves.toEqual({ kind: 'SENT', messageId: null });
  });

  it('recovers the id of an email Brevo had already sent', async () => {
    const { adapter } = createAdapter(
      jsonResponse(400, { code: 'duplicate_request', message: 'Duplicate' }),
      jsonResponse(200, listed),
    );
    await expect(adapter.send(message)).resolves.toEqual({ kind: 'SENT', messageId: '<ours@brevo>' });
  });

  it('trusts the duplicate notice when the id cannot be recovered', async () => {
    const { adapter } = createAdapter(
      jsonResponse(400, { code: 'duplicate_request' }),
      jsonResponse(500, {}),
    );
    await expect(adapter.send(message)).resolves.toEqual({ kind: 'SENT', messageId: null });
  });

  it.each([401, 403, 429, 500, 503])('retries on %i', async (status) => {
    const { adapter } = createAdapter(jsonResponse(status, { code: 'x' }));
    await expect(adapter.send(message)).resolves.toMatchObject({
      kind: 'FAILED',
      retryable: true,
      errorCode: `BREVO_HTTP_${status}`,
    });
  });

  it('retries without an answer', async () => {
    const { adapter } = createAdapter(networkError('ECONNRESET'));
    await expect(adapter.send(message)).resolves.toMatchObject({
      kind: 'FAILED',
      retryable: true,
      errorCode: 'BREVO_UNREACHABLE',
    });
  });

  it('does not retry an invalid email, nor store the address', async () => {
    const { adapter } = createAdapter(
      jsonResponse(400, { code: 'invalid_parameter', message: 'pruebas@example.com is not valid' }),
    );
    const result = await adapter.send(message);
    expect(result).toMatchObject({ kind: 'FAILED', retryable: false, errorCode: 'BREVO_HTTP_400' });
    expect(JSON.stringify(result)).not.toContain('pruebas@example.com');
  });
});

describe('BrevoMailerAdapter.findSentMessageId', () => {
  it('finds the email by its tag', async () => {
    const { adapter, requests } = createAdapter(jsonResponse(200, listed));
    await expect(adapter.findSentMessageId(message.reference, message.to)).resolves.toBe('<ours@brevo>');
    expect(requests[0]?.url.searchParams.get('email')).toBe('pruebas@example.com');
  });

  it('returns null when Brevo has no emails', async () => {
    const { adapter } = createAdapter(jsonResponse(200, {}));
    await expect(adapter.findSentMessageId(message.reference, message.to)).resolves.toBeNull();
  });

  it.each([
    ['an HTTP error', jsonResponse(500, {}), 'BREVO_HTTP_500'],
    ['no connection', networkError('ENOTFOUND'), 'BREVO_UNREACHABLE'],
    ['an unknown format', jsonResponse(200, { transactionalEmails: 'x' }), 'BREVO_INVALID_RESPONSE'],
  ])('fails without an answer on %s', async (_name, reply, code) => {
    const { adapter } = createAdapter(reply);
    await expect(adapter.findSentMessageId(message.reference, message.to)).rejects.toMatchObject({
      code,
    });
  });
});
