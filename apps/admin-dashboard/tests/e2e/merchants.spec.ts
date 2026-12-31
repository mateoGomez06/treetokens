import { expect, type Locator, type Page, test } from '@playwright/test';

import { sendOrder } from '../support/api-server';
import { TestDatabase } from '../support/test-database';
import { ADMIN, API_PORT, DATABASE_SUITE, openPanel, OPERATOR } from './support/panel';

interface Credentials {
  readonly apiKey: string;
  readonly secret: string;
}

test.describe('US5: comercios y sus llaves', () => {
  let database: TestDatabase;
  let shopNumber = 0;

  test.beforeAll(() => {
    database = TestDatabase.open(DATABASE_SUITE);
  });
  test.afterAll(async () => {
    // The other tests expect only the two merchants of the setup.
    await database.pool.query('TRUNCATE compensations, admin_audit_log CASCADE');
    await database.pool.query(
      `DELETE FROM merchant_api_keys WHERE merchant_id IN
         (SELECT id FROM merchants WHERE code LIKE 'navegador-%')`,
    );
    await database.pool.query("DELETE FROM merchants WHERE code LIKE 'navegador-%'");
    await database.close();
  });

  async function openMerchants(page: Page, email = ADMIN): Promise<void> {
    await openPanel(page, email);
    await page.getByRole('link', { name: 'Comercios' }).click();
    await expect(page.getByRole('heading', { name: 'Comercios', level: 1 })).toBeVisible();
  }

  async function fillMerchant(page: Page, code: string, name: string): Promise<void> {
    await page.getByRole('button', { name: 'Crear comercio' }).click();
    await page.getByLabel('Código').fill(code);
    await page.getByLabel('Nombre del comercio').fill(name);
    await page.getByLabel('Correo de contacto').fill('ana@example.com');
    await page.getByLabel('Tarifa por bono').fill('1.500');
    await page.getByRole('button', { name: 'Crear comercio' }).click();
  }

  /** What the person copies from the screen. */
  async function readCredentials(card: Locator): Promise<Credentials[]> {
    const texts = await card.locator('code').allTextContents();
    return Array.from({ length: texts.length / 2 }, (_, index) => ({
      apiKey: texts[index * 2] ?? '',
      secret: texts[index * 2 + 1] ?? '',
    }));
  }

  async function createShop(
    page: Page,
  ): Promise<{ readonly name: string; readonly code: string; readonly live: Credentials }> {
    shopNumber += 1;
    const code = `navegador-${shopNumber}`;
    const name = `Navegador ${shopNumber}`;
    await fillMerchant(page, code, name);
    const card = page.getByRole('region', { name: 'El comercio ya puede enviar órdenes' });
    await expect(card).toBeVisible();
    const [live] = await readCredentials(card);
    if (live === undefined) {
      throw new Error('The screen shows no key');
    }
    await page.getByRole('button', { name: 'Ya los guardé' }).click();
    return { name, code, live };
  }

  async function openShop(page: Page, name: string): Promise<void> {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  }

  test('crea un comercio, y sus llaves funcionan con la API en menos de 3 minutos', async ({
    page,
  }) => {
    await openMerchants(page);
    await fillMerchant(page, 'navegador-verde', 'Navegador Verde');

    const card = page.getByRole('region', { name: 'El comercio ya puede enviar órdenes' });
    await expect(card).toContainText('no se vuelven a mostrar');
    const [live, sandbox] = await readCredentials(card);
    expect(live?.secret).toMatch(/^sk_live_[0-9a-f]{64}$/);
    expect(await sendOrder(API_PORT, live ?? { apiKey: '', secret: '' }, 'ORD-REAL')).toBe(202);
    expect(await sendOrder(API_PORT, sandbox ?? { apiKey: '', secret: '' }, 'ORD-PRUEBA')).toBe(
      202,
    );

    await page.getByRole('button', { name: 'Ya los guardé' }).click();
    const row = page.getByRole('row').filter({ hasText: 'navegador-verde' });
    await expect(row).toContainText('$1.500');
    await expect(row).toContainText('Activo');
    await openShop(page, 'Navegador Verde');
    await expect(page.getByText(live?.apiKey ?? '-')).toBeVisible();
    expect(await page.content()).not.toContain('sk_live_');

    await page.getByRole('link', { name: 'Sus órdenes' }).click();
    await expect(page.getByText('ORD-REAL')).toBeVisible();
  });

  test('explica un código repetido y conserva lo escrito', async ({ page }) => {
    await openMerchants(page);

    await fillMerchant(page, 'tienda-demo', 'Otra demo');

    await expect(page.getByRole('form').getByRole('alert')).toHaveText(
      'El código tienda-demo ya es de otro comercio. Elige otro.',
    );
    await expect(page.getByLabel('Nombre del comercio')).toHaveValue('Otra demo');
    await expect(page.getByLabel('Tarifa por bono')).toHaveValue('1.500');
  });

  test('suspende un comercio después de confirmar, y lo reactiva', async ({ page }) => {
    await openMerchants(page);
    const { name, live } = await createShop(page);
    await openShop(page, name);

    await page.getByRole('button', { name: 'Suspender' }).click();
    expect(await sendOrder(API_PORT, live, 'ORD-1')).toBe(202);
    await page.getByRole('button', { name: 'Sí, suspender' }).click();
    await expect(page.getByRole('status')).toContainText('quedó suspendido');
    await expect(page.locator('header').getByText('Suspendido')).toBeVisible();
    expect(await sendOrder(API_PORT, live, 'ORD-2')).toBe(403);

    await page.getByRole('button', { name: 'Reactivar' }).click();
    await expect(page.getByRole('status')).toContainText('está activo');
    expect(await sendOrder(API_PORT, live, 'ORD-2')).toBe(202);
  });

  test('renueva una llave: la nueva sirve ya y la anterior 24 horas más', async ({ page }) => {
    await openMerchants(page);
    const { name, live } = await createShop(page);
    await openShop(page, name);
    const block = page.getByRole('region', { name: 'Llave real' });

    await block.getByRole('button', { name: 'Renovar' }).click();
    await expect(block.getByLabel(/^Sirve 24 horas más/)).toBeChecked();
    await block.getByRole('button', { name: 'Crear llave nueva' }).dblclick();

    const card = page.getByRole('region', { name: 'Esta es la llave nueva' });
    const [renewed] = await readCredentials(card);
    await expect(block.getByText(/^Deja de servir el/)).toHaveCount(1);
    await expect(block.getByRole('listitem')).toHaveCount(2);
    expect(await sendOrder(API_PORT, renewed ?? live, 'CON-NUEVA')).toBe(202);
    expect(await sendOrder(API_PORT, live, 'CON-ANTERIOR')).toBe(202);

    await page.getByRole('button', { name: 'Ya los guardé' }).click();
    await block.getByRole('button', { name: 'Renovar' }).click();
    await block.getByLabel(/^Se anula ahora/).check();
    await block.getByRole('button', { name: 'Crear llave nueva' }).click();
    await expect(card).toBeVisible();
    await expect(block.getByRole('listitem')).toHaveCount(1);
    expect(await sendOrder(API_PORT, renewed ?? live, 'X')).toBe(401);
    expect(await sendOrder(API_PORT, live, 'X')).toBe(401);
  });

  test('avisa si otra persona cambió los datos, sin perder su cambio', async ({ page, browser }) => {
    await openMerchants(page);
    const { name } = await createShop(page);
    await openShop(page, name);
    await page.getByRole('button', { name: 'Editar datos' }).click();

    const other = await browser.newPage();
    await openPanel(other, ADMIN);
    await other.goto(page.url());
    await other.getByRole('button', { name: 'Editar datos' }).click();
    await other.getByLabel('Tarifa por bono').fill('2.000');
    await other.getByRole('button', { name: 'Guardar' }).click();
    await expect(other.getByRole('status')).toHaveText('Los datos quedaron guardados.');
    await other.close();

    await page.getByLabel('Tarifa por bono').fill('900');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('form').getByRole('alert')).toContainText('Otra persona cambió');
    await expect(page.getByLabel('Tarifa por bono')).toHaveValue('900');
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(page.getByText('$2.000')).toBeVisible();
  });

  test('no pierde lo escrito si se corta la conexión', async ({ page, context }) => {
    await openMerchants(page);
    const { name } = await createShop(page);
    await openShop(page, name);
    await page.getByRole('button', { name: 'Editar datos' }).click();
    await page.getByLabel('Correo de contacto').fill('luis@example.com');

    await context.setOffline(true);
    await page.getByRole('button', { name: 'Guardar' }).click();

    await expect(page.getByRole('form').getByRole('alert')).toContainText('No recibimos respuesta');
    await expect(page.getByLabel('Correo de contacto')).toHaveValue('luis@example.com');
    await context.setOffline(false);
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('status')).toHaveText('Los datos quedaron guardados.');
  });

  test('un operador ve y suspende, pero no crea, edita ni renueva', async ({ page }) => {
    await openMerchants(page, OPERATOR);
    await expect(page.getByRole('button', { name: 'Crear comercio' })).toHaveCount(0);

    await openShop(page, 'Otra tienda');

    await expect(page.getByRole('button', { name: 'Suspender' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Llave real' })).toContainText(
      'No tiene ninguna que funcione.',
    );
    for (const name of ['Editar datos', 'Renovar', 'Crear llave']) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
  });

  test('explica una dirección que no es de ningún comercio', async ({ page }) => {
    await openPanel(page, ADMIN);

    await page.goto('/comercios/no-existe');

    await expect(page.getByText(/No encontramos|no existe/i).first()).toBeVisible();
  });
});
