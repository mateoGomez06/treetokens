import { createDecipheriv } from 'node:crypto';

import { createApiCredential } from '@/server/application/api-credential';
import { isInView, parseMerchantView, parseRate } from '@/server/domain/merchant';
import { can } from '@/server/domain/permissions';
import {
  KmsSecretEncryptor,
  LocalSecretEncryptor,
} from '@/server/infrastructure/security/secret-encryptors';

describe('rate typed by a person', () => {
  it.each([
    ['500', 500],
    ['1.500', 1500],
    ['1', 1],
    ['1.000.000', 1_000_000],
  ])('reads %s', (text, expected) => expect(parseRate(text)).toBe(expected));

  it.each(['', '0', '-500', '500,5', '1.000.001', 'gratis'])('rejects %p', (text) =>
    expect(parseRate(text)).toBeNull(),
  );
});

describe('pages of the list', () => {
  it('opens all of them when the address says something else', () => {
    expect(parseMerchantView(undefined)).toBe('todos');
    expect(parseMerchantView('inventado')).toBe('todos');
    expect(parseMerchantView('suspendidos')).toBe('suspendidos');
  });

  it('only shows an inactive merchant among all', () => {
    expect(isInView('INACTIVE', 'todos')).toBe(true);
    expect(isInView('INACTIVE', 'activos')).toBe(false);
    expect(isInView('INACTIVE', 'suspendidos')).toBe(false);
    expect(isInView('SUSPENDED', 'suspendidos')).toBe(true);
    expect(isInView('ACTIVE', 'activos')).toBe(true);
  });
});

describe('who can change a merchant', () => {
  it('lets the operator suspend, but not create, edit or renew', () => {
    expect(can('STA_OPERATOR', 'merchants.view')).toBe(true);
    expect(can('STA_OPERATOR', 'merchants.suspend')).toBe(true);
    expect(can('STA_OPERATOR', 'merchants.manage')).toBe(false);
    expect(can('SUPERADMIN', 'merchants.manage')).toBe(true);
  });
});

describe('new key', () => {
  it('says which shop it belongs to and whether it is a test one', () => {
    const live = createApiCredential('tienda-verde', false);
    const test = createApiCredential('ab-1', true);

    expect(live.apiKey).toMatch(/^sta_live_tiendaverd_[0-9a-f]{24}$/);
    expect(live.secret).toMatch(/^sk_live_[0-9a-f]{64}$/);
    expect(test.apiKey).toMatch(/^sta_test_ab1_[0-9a-f]{24}$/);
    expect(test.secret).toMatch(/^sk_test_[0-9a-f]{64}$/);
  });

  it('fits in its column with the longest code, and never repeats', () => {
    const keys = Array.from({ length: 200 }, () => createApiCredential('a'.repeat(50), false));

    expect(Math.max(...keys.map(({ apiKey }) => apiKey.length))).toBeLessThanOrEqual(64);
    expect(new Set(keys.map(({ apiKey }) => apiKey)).size).toBe(200);
    expect(new Set(keys.map(({ secret }) => secret)).size).toBe(200);
  });
});

describe('encryption on this computer', () => {
  const KEY = 'ab'.repeat(32);

  it('can be undone only with the same key', async () => {
    const encrypted = await new LocalSecretEncryptor(KEY).encrypt('sk_live_ñ');
    const [iv = '', tag = '', ciphertext = ''] = encrypted
      .replace('local:v1:aes256gcm:', '')
      .split(':');
    const decrypt = (key: string): string => {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        Buffer.from(key, 'hex'),
        Buffer.from(iv, 'base64'),
      ).setAuthTag(Buffer.from(tag, 'base64'));
      return decipher.update(ciphertext, 'base64', 'utf8') + decipher.final('utf8');
    };

    expect(encrypted).not.toContain('sk_live');
    expect(decrypt(KEY)).toBe('sk_live_ñ');
    expect(() => decrypt('cd'.repeat(32))).toThrow();
  });

  it('gives a different result every time', async () => {
    const encryptor = new LocalSecretEncryptor(KEY);

    expect(await encryptor.encrypt('igual')).not.toBe(await encryptor.encrypt('igual'));
  });
});

describe('encryption in the cloud', () => {
  const keyName = 'projects/p/locations/l/keyRings/r/cryptoKeys/k';
  const identity = () => Response.json({ access_token: 'permiso' });

  it('asks KMS with the identity of the panel', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(identity())
      .mockResolvedValueOnce(Response.json({ ciphertext: 'Y2lmcmFkbw==' }));

    expect(await new KmsSecretEncryptor({ keyName, fetchFn }).encrypt('secreto')).toBe(
      'kms:v1:Y2lmcmFkbw==',
    );

    expect(fetchFn.mock.calls[0][1].headers).toEqual({ 'Metadata-Flavor': 'Google' });
    const [url, request] = fetchFn.mock.calls[1];
    expect(url).toBe(`https://cloudkms.googleapis.com/v1/${keyName}:encrypt`);
    expect(request.headers.Authorization).toBe('Bearer permiso');
    expect(JSON.parse(request.body)).toEqual({
      plaintext: Buffer.from('secreto').toString('base64'),
    });
  });

  it.each([
    ['there is no identity', [new Response('', { status: 404 })], /no entregó el permiso/],
    ['KMS refuses', [identity(), new Response('secreto', { status: 403 })], /KMS respondió 403/],
    ['the answer is not understood', [identity(), Response.json({ otro: 1 })], /ciphertext/],
  ])('creates no key when %s', async (_case, answers, message) => {
    const fetchFn = jest.fn();
    answers.forEach((answer) => fetchFn.mockResolvedValueOnce(answer));
    const encrypting = new KmsSecretEncryptor({ keyName, fetchFn }).encrypt('secreto');

    await expect(encrypting).rejects.toThrow(message);
    await expect(encrypting).rejects.not.toThrow(/secreto/);
  });
});
