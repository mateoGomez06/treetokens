import { expect, type Page, test } from '@playwright/test';

import { type NewOrder, TestDatabase } from '../support/test-database';
import { ADMIN, DATABASE_SUITE, openPanel, OPERATOR, WORKER_URL } from './support/panel';

/** The worker leaves the newest orders to their notice, so these are older. */
const createdAt = new Date(Date.now() - 5 * 60_000).toISOString();

test.describe('US3: resolver órdenes con error', () => {
  let database: TestDatabase;

  test.beforeAll(() => {
    database = TestDatabase.open(DATABASE_SUITE);
  });
  test.afterAll(async () => database.close());

  test.beforeEach(async () => {
    // The ledger refuses to delete, but the test database can be emptied whole.
    await database.pool.query('TRUNCATE compensations, dlq_events, merchant_ledger CASCADE');
  });

  async function createFailedOrder(
    externalOrderId: string,
    order: NewOrder = {},
    errorCode = 'CLIMATETRADE_HTTP_503',
  ): Promise<{ readonly orderId: string; readonly failureId: string }> {
    const orderId = await database.createOrder('tienda-demo', {
      externalOrderId,
      status: 'FAILED',
      lastError: `${errorCode}: internal detail`,
      createdAt,
      ...order,
    });
    return { orderId, failureId: await database.createFailure(orderId, { errorCode }) };
  }

  const createUncertainOrder = async (externalOrderId: string) =>
    createFailedOrder(externalOrderId, { purchaseRequestedAt: createdAt }, 'PURCHASE_OUTCOME_UNKNOWN');

  /** What the worker does every few seconds. */
  async function runWorker(): Promise<void> {
    const response = await fetch(`${WORKER_URL}/tasks/sweep`, { method: 'POST' });
    expect(response.status).toBe(200);
  }

  const debitsOf = async (orderId: string): Promise<number> =>
    database.count('merchant_ledger', "entry_type = 'DEBIT_OFFSET' AND reference_id = $1", [orderId]);

  const menuLink = (page: Page) =>
    page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', {
      name: /^Contingencia/,
    });

  test('desde la orden: ve la causa, la reintenta y se completa con un solo cobro', async ({
    page,
  }) => {
    const { orderId } = await createFailedOrder('ORD-CAIDA');
    await openPanel(page);
    await expect(menuLink(page)).toHaveText(/1 por resolver/);

    await page.goto(`/compensaciones/${orderId}`);
    await page.getByRole('link', { name: 'Resolver en Contingencia' }).click();
    await expect(page.getByRole('heading', { name: 'Orden ORD-CAIDA' })).toBeVisible();
    const content = page.getByRole('main');
    for (const text of [
      'ClimateTrade rechazó o no pudo procesar la compra',
      'Paso: Compra del bono. Intentos: 5.',
      'CLIMATETRADE_HTTP_503',
      'Tienda Demo S.A.S.',
      'comprador@example.com',
    ]) {
      await expect(content).toContainText(text);
    }
    expect(await page.content()).not.toContain('internal detail');

    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(content).toContainText('La orden volvió al proceso');
    await expect(content).toContainText(OPERATOR);
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(menuLink(page)).toHaveText('Contingencia');

    await runWorker();
    await page.getByRole('link', { name: 'Ver la orden completa' }).click();
    await expect(page.getByText('Completada')).toBeVisible();
    expect(await debitsOf(orderId)).toBe(1);
  });

  test('compra incierta: exige una respuesta y anota la compra que ya existía', async ({ page }) => {
    const { orderId, failureId } = await createUncertainOrder('ORD-DUDA');
    await openPanel(page);
    await menuLink(page).click();
    const row = page.getByRole('row').filter({ hasText: 'ORD-DUDA' });
    await expect(row).toContainText('Revisar la compra');
    await expect(row.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Reintentar todas/ })).toHaveCount(0);

    await row.getByRole('link', { name: 'ORD-DUDA' }).click();
    await expect(page.getByText('Falta confirmar la compra')).toBeVisible();
    await expect(page.getByRole('main')).toContainText('10 kg');
    const save = page.getByRole('button', { name: 'Guardar respuesta' });
    await expect(save).toBeDisabled();

    await page.getByLabel('Sí, está comprada').check();
    await page.getByLabel('Referencia de la compra').fill('CT-981');
    await page.getByLabel('Costo').fill('cinco');
    await save.click();
    await expect(page.getByText('Escribe el costo solo con números')).toBeVisible();
    await expect(page.getByLabel('Referencia de la compra')).toHaveValue('CT-981');
    expect(await database.count('dlq_events', 'id = $1 AND is_resolved', [failureId])).toBe(0);

    await page.getByLabel('Costo').fill('0,0506');
    await save.click();
    await expect(page.getByRole('main')).toContainText('La orden volvió al proceso');
    await runWorker();
    expect(
      await database.count(
        'compensations',
        `id = $1 AND status = 'COMPLETED' AND climatetrade_tx_id = 'CT-981'
         AND climatetrade_cost_amount = 0.0506`,
        [orderId],
      ),
    ).toBe(1);
    expect(await debitsOf(orderId)).toBe(1);
  });

  test('no acepta la referencia de otra orden; si no se compró, la compra una vez', async ({
    page,
  }) => {
    await database.createOrder('tienda-demo', { txId: 'CT-AJENA', createdAt });
    const { orderId, failureId } = await createUncertainOrder('ORD-DUDA');
    await openPanel(page);
    await page.goto(`/contingencia/${failureId}`);

    await page.getByLabel('Sí, está comprada').check();
    await page.getByLabel('Referencia de la compra').fill('CT-AJENA');
    await page.getByLabel('Costo').fill('0,05');
    await page.getByRole('button', { name: 'Guardar respuesta' }).click();
    await expect(page.getByText('Esa referencia ya es de otra orden')).toBeVisible();
    expect(await debitsOf(orderId)).toBe(0);

    await page.getByLabel('No, no aparece').check();
    await page.getByRole('button', { name: 'Guardar respuesta' }).click();
    await expect(page.getByRole('main')).toContainText('La orden volvió al proceso');
    await runWorker();
    expect(await database.count('compensations', "id = $1 AND status = 'COMPLETED'", [orderId])).toBe(1);
    expect(await debitsOf(orderId)).toBe(1);
  });

  test('dos personas a la vez: una la reintenta y la otra recibe el aviso', async ({
    browser,
    page,
  }) => {
    const { orderId, failureId } = await createFailedOrder('ORD-DOS');
    const otherContext = await browser.newContext();
    const otherPage = await otherContext.newPage();
    await openPanel(page);
    await openPanel(otherPage, ADMIN);
    const pages = [page, otherPage];
    for (const person of pages) {
      await person.goto(`/contingencia/${failureId}`);
    }

    await Promise.all(
      pages.map((person) => person.getByRole('button', { name: 'Reintentar' }).click()),
    );
    for (const person of pages) {
      await expect(person.getByRole('main')).toContainText('La orden volvió al proceso');
    }
    const warnings = await Promise.all(
      pages.map((person) => person.getByText('Otra persona ya lo resolvió.').count()),
    );
    expect(warnings.sort()).toEqual([0, 1]);

    await runWorker();
    expect(await debitsOf(orderId)).toBe(1);
    await otherContext.close();
  });

  test('cierra con motivo, y quedan el motivo y la persona', async ({ page }) => {
    const { orderId } = await createFailedOrder('ORD-CERRAR');
    await openPanel(page);
    await menuLink(page).click();
    await page.getByRole('link', { name: 'ORD-CERRAR' }).click();
    await page.getByText('Cerrar sin reintentar').click();
    await page.getByLabel('Motivo').fill('El comercio devolvió el dinero <b>ayer</b>');
    await page.getByRole('button', { name: 'Cerrar con este motivo' }).click();

    const content = page.getByRole('main');
    await expect(content).toContainText('Motivo: El comercio devolvió el dinero <b>ayer</b>');
    await expect(content).toContainText(OPERATOR);

    await page.getByRole('link', { name: 'Volver a la lista' }).click();
    await expect(page.getByText('No hay órdenes por resolver.')).toBeVisible();
    await page.getByRole('link', { name: 'Resueltas' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'ORD-CERRAR' })).toContainText(
      'Cerrada con motivo',
    );
    await runWorker();
    expect(await debitsOf(orderId)).toBe(0);
  });

  test('un aviso sin orden se puede ver y cerrar, pero no reintentar', async ({ page }) => {
    await database.createUnreadableNotice();
    await openPanel(page);
    await menuLink(page).click();
    await page.getByRole('link', { name: 'Aviso sin orden' }).click();

    await expect(page.getByText('Llegó un aviso que no se puede leer')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await page.getByLabel('Motivo').fill('Aviso de una prueba técnica');
    await page.getByRole('button', { name: 'Cerrar con este motivo' }).click();
    await expect(page.getByRole('main')).toContainText('Cerrada sin reintentar');
  });

  test('reintenta todas las que se pueden y dice cuántas esperan revisión', async ({ page }) => {
    const first = await createFailedOrder('ORD-A');
    const second = await createFailedOrder('ORD-B');
    await createUncertainOrder('ORD-DUDA');
    await openPanel(page);
    await menuLink(page).click();

    await page.getByRole('button', { name: 'Reintentar todas (2)' }).click();
    await expect(
      page.getByText(
        '2 órdenes volvieron al proceso. 1 orden espera que revises su compra en ClimateTrade.',
      ),
    ).toBeVisible();
    await expect(page.getByRole('row')).toHaveCount(2);

    await runWorker();
    expect(await debitsOf(first.orderId)).toBe(1);
    expect(await debitsOf(second.orderId)).toBe(1);
  });

  test('desde la lista reintenta una sola', async ({ page }) => {
    await createFailedOrder('ORD-A');
    await createFailedOrder('ORD-B');
    await openPanel(page);
    await menuLink(page).click();

    await page.getByRole('button', { name: 'Reintentar ORD-A' }).click();
    await expect(page.getByText('La orden volvió al proceso.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'ORD-A' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'ORD-B' })).toBeVisible();
  });
});
