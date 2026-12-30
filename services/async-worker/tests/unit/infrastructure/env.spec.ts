import { loadEnv } from '../../../src/infrastructure/config/env';

const valid = {
  APP_STAGE: 'preproduction',
  DATABASE_URL: 'postgresql://localhost:5433/treetokens_db',
  EMAIL_REDIRECT_TO: 'pruebas@example.com',
};

describe('loadEnv', () => {
  it('defaults to simulators on the preproduction server', () => {
    expect(loadEnv(valid)).toMatchObject({
      CLIMATETRADE_PROVIDER: 'mock',
      EMAIL_PROVIDER: 'mock',
      FX_PROVIDER: 'mock',
      CLIMATETRADE_BASE_URL: 'https://pre.backend.climatetrade.com',
      CLIMATETRADE_INTEGRATION_CODE: 'prueba',
    });
  });

  it.each([
    ['APP_STAGE', 'production'],
    ['APP_STAGE', undefined],
    ['CLIMATETRADE_BASE_URL', 'https://backend.climatetrade.com'],
    ['CLIMATETRADE_BASE_URL', 'http://pre.backend.climatetrade.com'],
    ['CLIMATETRADE_BASE_URL', 'https://pre.backend.climatetrade.com.example.com'],
    ['CLIMATETRADE_BASE_URL', 'https://pre.backend.climatetrade.com@example.com'],
    ['CLIMATETRADE_BASE_URL', 'not-a-url'],
    ['CLIMATETRADE_INTEGRATION_CODE', 'Produccion'],
    ['EMAIL_REDIRECT_TO', undefined],
    ['EMAIL_REDIRECT_TO', 'not-an-email'],
    ['DATABASE_URL', undefined],
  ])('refuses to start with %s=%s', (name, value) => {
    expect(() => loadEnv({ ...valid, [name]: value })).toThrow(
      new RegExp(`^Configuración no válida\\. ${name}: `),
    );
  });

  it('requires the credentials of each real provider', () => {
    expect(() =>
      loadEnv({ ...valid, CLIMATETRADE_PROVIDER: 'http', CLIMATETRADE_API_KEY: ' ' }),
    ).toThrow(/CLIMATETRADE_API_KEY: es obligatoria/);
    expect(() => loadEnv({ ...valid, EMAIL_PROVIDER: 'brevo' })).toThrow(
      /BREVO_API_KEY: es obligatoria.*EMAIL_SENDER_ADDRESS: es obligatoria/,
    );
  });

  it('accepts real providers with their credentials', () => {
    const env = loadEnv({
      ...valid,
      CLIMATETRADE_PROVIDER: 'http',
      CLIMATETRADE_API_KEY: 'key',
      EMAIL_PROVIDER: 'brevo',
      BREVO_API_KEY: 'key',
      EMAIL_SENDER_ADDRESS: 'no-reply@example.com',
    });
    expect(env).toMatchObject({ CLIMATETRADE_PROVIDER: 'http', EMAIL_PROVIDER: 'brevo' });
  });

  it('never shows a rejected value, which could be a credential', () => {
    const secret = 'postgres-password-123';
    try {
      loadEnv({ ...valid, APP_STAGE: secret, EMAIL_REDIRECT_TO: secret, CLIMATETRADE_BASE_URL: secret });
      throw new Error('loadEnv should have failed');
    } catch (error: unknown) {
      expect(String(error)).toContain('Configuración no válida');
      expect(String(error)).not.toContain(secret);
    }
  });
});
