import { expect, test } from '@playwright/test';

import { currentMonth, formatMonthName } from '../../src/server/domain/month';
import { TestDatabase } from '../support/test-database';
import { DATABASE_SUITE, openPanel } from './support/panel';

const IN_OCTOBER = '2026-10-15T15:00:00.000Z';

test.describe('US2: ver qué pasa con cada orden', () => {
  let database: TestDatabase;

  test.beforeAll(() => {
    database = TestDatabase.open(DATABASE_SUITE);
  });
  test.afterAll(async () => database.close());

  test.beforeEach(async ({ page }) => {
    await database.pool.query('TRUNCATE compensations CASCADE');
    await database.createOrder('tienda-demo', {
      externalOrderId: 'ORD-1001',
      bonos: 2,
      customerEmail: 'ana.ruiz@example.com',
      txId: 'CT-555',
      certificateUrl: 'https://certificados.example.com/1.pdf',
    });
    await openPanel(page);
  });

  test('encuentra una orden por número, correo o referencia y muestra todo', async ({ page }) => {
    await page.getByRole('link', { name: 'Compensaciones' }).click();

    for (const text of ['ord-1001', 'ana.ruiz@example.com', 'CT-555']) {
      await page.getByRole('searchbox').fill(text);
      await page.getByRole('button', { name: 'Buscar' }).click();
      const results = page.getByRole('region', { name: 'Resultados de la búsqueda' });
      await expect(results.getByText(text, { exact: true })).toBeVisible();
      await expect(results.getByRole('link', { name: 'ORD-1001' })).toBeVisible();
      expect(page.url()).not.toContain('ana.ruiz');
    }

    await page.getByRole('link', { name: 'ORD-1001' }).click();
    await expect(page.getByRole('heading', { name: 'Orden ORD-1001' })).toBeVisible();
    const content = page.getByRole('main');
    for (const text of [
      'Tienda Demo S.A.S.',
      'ana.ruiz@example.com',
      '20 kg',
      '$1.000',
      '0,05 USD',
      'CT-555',
      'Enviado',
    ]) {
      await expect(content).toContainText(text);
    }
    await expect(page.getByRole('link', { name: 'Ver certificado' })).toHaveAttribute(
      'href',
      'https://certificados.example.com/1.pdf',
    );
  });

  test('la lista oculta el correo del comprador', async ({ page }) => {
    await page.getByRole('link', { name: 'Compensaciones' }).click();

    await expect(page.getByText('a•••@example.com')).toBeVisible();
    expect(await page.content()).not.toContain('ana.ruiz');
  });

  test('una orden que se completa aparece sola en menos de 1 minuto', async ({ page }) => {
    const id = await database.createOrder('tienda-demo', {
      externalOrderId: 'ORD-NUEVA',
      status: 'PROCESSING',
    });
    await page.clock.install();
    await page.goto('/compensaciones');
    const row = page.getByRole('row').filter({ hasText: 'ORD-NUEVA' });
    await expect(row).toContainText('Procesando');

    await database.pool.query("UPDATE compensations SET status = 'COMPLETED' WHERE id = $1", [id]);
    await page.clock.runFor(30_000);

    await expect(row).toContainText('Completada');
  });

  test('las órdenes reales y las de prueba no se mezclan', async ({ page }) => {
    await database.createOrder('tienda-demo', {
      externalOrderId: 'PRUEBA-1',
      bonos: 7,
      isTest: true,
      emailStatus: 'PENDING',
    });
    await page.goto('/');
    await expect(page.getByText('Bonos comprados').locator('..')).toContainText('2');
    await expect(page.getByText('PRUEBA-1')).toHaveCount(0);

    await page.getByRole('link', { name: 'Pruebas' }).click();
    await expect(page.getByText('Bonos simulados').locator('..')).toContainText('7');
    await expect(page.getByText('ORD-1001')).toHaveCount(0);
    await expect(page.getByText('No compran bonos ni se cobran.')).toBeVisible();
  });

  test('los totales y la lista corresponden al mes elegido', async ({ page }) => {
    await database.createOrder('otra-tienda', {
      externalOrderId: 'ORD-OCTUBRE',
      bonos: 5,
      createdAt: IN_OCTOBER,
    });
    await page.goto('/');
    const thisMonth = formatMonthName(currentMonth(new Date()));
    await expect(page.getByRole('heading', { name: `Resumen de ${thisMonth}` })).toBeVisible();

    await page.getByLabel('Mes').selectOption({ label: 'Octubre 2026' });
    await expect(page.getByRole('heading', { name: 'Resumen de Octubre 2026' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('$2.500');

    await page.getByRole('link', { name: 'Compensaciones' }).click();
    await expect(page.getByText('ORD-OCTUBRE')).toBeVisible();
    await expect(page.getByText('ORD-1001')).toHaveCount(0);
  });

  test('una orden con error explica la causa', async ({ page }) => {
    await database.createOrder('tienda-demo', {
      externalOrderId: 'ORD-FALLIDA',
      status: 'FAILED',
      lastError: 'CLIMATETRADE_HTTP_500: internal detail',
    });
    await page.goto('/');
    await page.getByRole('link', { name: /^Con error/ }).click();
    await page.getByRole('link', { name: 'ORD-FALLIDA' }).click();

    await expect(page.getByText('ClimateTrade rechazó o no pudo procesar la compra')).toBeVisible();
    await expect(page.getByText('CLIMATETRADE_HTTP_500')).toBeVisible();
    expect(await page.content()).not.toContain('internal detail');

    await page.getByRole('link', { name: 'Volver a la lista' }).click();
    await expect(page).toHaveURL(/estado=error/);
  });

  test('recorre más de una página y filtra por comercio', async ({ page }) => {
    await Promise.all(
      Array.from({ length: 55 }, (_, index) =>
        database.createOrder('otra-tienda', {
          externalOrderId: `OTRA-${index}`,
          createdAt: new Date(Date.now() - (index + 1) * 1000).toISOString(),
        }),
      ),
    );
    await page.goto('/compensaciones');
    await page.getByLabel('Comercio').selectOption({ label: 'Otra tienda' });
    await expect(page.getByRole('link', { name: 'Todas (55)' })).toBeVisible();
    await expect(page.getByRole('row')).toHaveCount(51);

    await page.getByRole('link', { name: 'Ver más antiguas' }).click();
    await expect(page.getByRole('row')).toHaveCount(6);
    await page.getByRole('link', { name: 'Volver a las más recientes' }).click();
    await expect(page.getByRole('row')).toHaveCount(51);
  });

  test('un nombre con etiquetas se muestra como texto', async ({ page }) => {
    await database.createOrder('tienda-demo', {
      externalOrderId: 'ORD-HTML',
      customerFirstName: '<img src=x onerror="document.title=1">',
    });
    await page.goto('/compensaciones');

    await expect(page.getByText('<img src=x onerror=')).toBeVisible();
    await expect(page).toHaveTitle(/Compensaciones/);
  });

  test('si la base de datos falla, avisa y deja reintentar, sin mostrar ceros', async ({ page }) => {
    await database.pool.query('ALTER TABLE compensations RENAME TO compensations_away');
    try {
      await page.goto('/');
      await expect(page.getByText('No pudimos cargar los datos')).toBeVisible();
      await expect(page.getByText('Bonos comprados')).toHaveCount(0);
    } finally {
      await database.pool.query('ALTER TABLE compensations_away RENAME TO compensations');
    }
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Bonos comprados')).toBeVisible();
  });

  test('una orden que no existe lo dice', async ({ page }) => {
    await page.goto('/compensaciones/01900000-0000-7000-8000-000000000000');

    await expect(page.getByText('No encontramos esta página')).toBeVisible();
  });
});
