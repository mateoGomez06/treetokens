import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { TestDatabase } from '../support/test-database';
import {
  ADMIN,
  DATABASE_SUITE,
  FORGETFUL_OPERATOR,
  LEAVING_OPERATOR,
  MERCHANT,
  openPanel,
  PANEL_LOG,
  PASSWORD,
  signIn,
} from './support/panel';

const REJECTED = 'El correo o la contraseña no son correctos.';

test.describe('US1: entrar con una cuenta propia', () => {
  let database: TestDatabase;

  test.beforeAll(() => {
    database = TestDatabase.open(DATABASE_SUITE);
  });
  test.afterAll(async () => database.close());

  test('sin sesión, toda pantalla lleva al inicio de sesión', async ({ page }) => {
    const id = await database.createOrder('tienda-demo', { externalOrderId: 'SECRETA-1' });

    const failureId = await database.createFailure(id);

    for (const path of [
      '/',
      '/compensaciones',
      `/compensaciones/${id}`,
      '/contingencia',
      `/contingencia/${failureId}`,
    ]) {
      const response = await page.request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(307);
      expect(await response.text()).not.toContain('SECRETA-1');

      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    }
  });

  test('una cuenta activa entra y ve su correo, su rol y el entorno', async ({ page }) => {
    await openPanel(page, ADMIN);

    await expect(page.getByText(ADMIN)).toBeVisible();
    await expect(page.getByText('Administrador', { exact: true })).toBeVisible();
    await expect(page.getByText('Preproducción')).toBeVisible();

    await page.goto('/login');
    await expect(page).toHaveURL(/\/$/);
  });

  test('una contraseña equivocada y un correo inexistente reciben el mismo mensaje', async ({
    page,
  }) => {
    await signIn(page, ADMIN, 'equivocada');
    await expect(page.getByText(REJECTED)).toBeVisible();
    await expect(page.getByLabel('Correo')).toHaveValue(ADMIN);

    await signIn(page, 'nadie@example.com');
    await expect(page.getByText(REJECTED)).toBeVisible();
  });

  test('una cuenta de comercio no entra', async ({ page }) => {
    await signIn(page, MERCHANT);

    await expect(page.getByText(REJECTED)).toBeVisible();
    await page.goto('/compensaciones');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('desactivar una cuenta la saca en el siguiente clic', async ({ page }) => {
    await openPanel(page, LEAVING_OPERATOR);
    await database.pool.query('UPDATE users SET is_active = false WHERE email = $1', [
      LEAVING_OPERATOR,
    ]);

    await page.getByRole('link', { name: 'Compensaciones' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('cerrar sesión impide volver a ver los datos', async ({ page }) => {
    await openPanel(page);
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('una pestaña olvidada termina en el inicio de sesión', async ({ page }) => {
    await page.clock.install();
    await openPanel(page);
    await database.pool.query("UPDATE user_sessions SET last_seen_at = now() - interval '31 min'");

    await page.clock.runFor(31 * 60_000);
    await expect(page).toHaveURL(/\/login$/);
  });

  test('la contraseña se recupera con un enlace que sirve una vez', async ({ page }) => {
    const newPassword = 'otra frase larga de prueba';

    await page.goto('/login');
    await page.getByRole('link', { name: '¿Olvidaste tu contraseña?' }).click();
    await expect(page).toHaveURL(/\/recuperar$/);
    await page.getByLabel('Correo').fill(FORGETFUL_OPERATOR);
    await page.getByRole('button', { name: 'Enviar enlace' }).click();
    await expect(page.getByText('Si ese correo tiene una cuenta')).toBeVisible();

    let link = '';
    await expect(() => {
      link = /http\S+codigo=[\w-]+/.exec(readFileSync(PANEL_LOG, 'utf8'))?.[0] ?? '';
      expect(link).not.toBe('');
    }).toPass();

    await page.goto(link);
    await expect(page).toHaveURL(/\/crear-contrasena$/);
    await page.getByLabel('Contraseña nueva').fill('corta');
    await page.getByLabel('Repite la contraseña').fill('corta');
    await page.getByRole('button', { name: 'Guardar contraseña' }).click();
    await expect(page.getByText('Usa al menos 12 caracteres.')).toBeVisible();

    await page.getByLabel('Contraseña nueva').fill(newPassword);
    await page.getByLabel('Repite la contraseña').fill(newPassword);
    await page.getByRole('button', { name: 'Guardar contraseña' }).click();
    await page.getByRole('link', { name: 'Entrar al panel' }).click();

    await signIn(page, FORGETFUL_OPERATOR, PASSWORD);
    await expect(page.getByText(REJECTED)).toBeVisible();
    await openPanel(page, FORGETFUL_OPERATOR, newPassword);
  });

  test('un enlace sin código invita a pedir otro', async ({ page }) => {
    await page.goto('/crear-contrasena');

    await expect(page.getByText('Este enlace ya no sirve o está incompleto.')).toBeVisible();
  });

  test('ninguna página se puede incrustar en otro sitio', async ({ request }) => {
    const headers = (await request.get('/login')).headers();

    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-powered-by']).toBeUndefined();
  });
});
