import { readFile } from 'node:fs/promises';

import { expect, type Page, test } from '@playwright/test';

import { currentMonth, formatMonthName } from '../../src/server/domain/month';
import { TestDatabase } from '../support/test-database';
import { ADMIN, DATABASE_SUITE, openPanel, OPERATOR } from './support/panel';

const SHOP = 'Tienda Demo S.A.S.';

test.describe('US4: cobrar a los comercios', () => {
  let database: TestDatabase;
  let shopId: string;

  test.beforeAll(async () => {
    database = TestDatabase.open(DATABASE_SUITE);
    const result = await database.pool.query<{ id: string }>(
      "SELECT id FROM merchants WHERE code = 'tienda-demo'",
    );
    shopId = result.rows[0]?.id ?? '';
  });
  test.afterAll(async () => {
    await database.clearLedger();
    await database.close();
  });

  test.beforeEach(async () => {
    await database.pool.query('TRUNCATE compensations CASCADE');
    await database.clearLedger();
    const orderId = await database.createOrder('tienda-demo', { externalOrderId: 'ORD-COBRO' });
    await database.addMovement(shopId, {
      type: 'DEBIT_OFFSET',
      amountCop: 100_000,
      reference: orderId,
      metadata: { external_order_id: 'ORD-COBRO' },
    });
  });

  async function openBilling(page: Page, email = OPERATOR): Promise<void> {
    await openPanel(page, email);
    await page.getByRole('link', { name: 'Facturación' }).click();
    await expect(page.getByRole('heading', { name: /^Facturación de/ })).toBeVisible();
  }

  async function fillPayment(page: Page, amount: string, reference: string): Promise<void> {
    await page.getByRole('button', { name: 'Registrar pago' }).click();
    await page.getByLabel('Comercio que pagó').selectOption({ value: shopId });
    await page.getByLabel('Valor').fill(amount);
    await page.getByLabel('Referencia bancaria').fill(reference);
    await page.getByRole('button', { name: 'Continuar' }).click();
  }

  const accountRow = (page: Page) =>
    page.getByRole('region', { name: 'Estado de cuenta' }).getByRole('row').filter({ hasText: SHOP });
  const movements = (page: Page) => page.getByRole('region', { name: 'Movimientos' });
  const paymentCount = async () =>
    database.count('merchant_ledger', "entry_type = 'CREDIT_PAYMENT'");

  test('registra un pago: confirma antes, baja el saldo y muestra quién lo hizo', async ({
    page,
  }) => {
    await openBilling(page);
    const month = formatMonthName(currentMonth(new Date()));
    await expect(page.getByRole('heading', { name: `Facturación de ${month}` })).toBeVisible();
    await expect(accountRow(page)).toContainText('$100.000');
    await expect(page.getByText('Sin movimientos este mes').first()).toBeVisible();
    await expect(movements(page).getByRole('link', { name: 'ORD-COBRO' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Registrar ajuste' })).toHaveCount(0);

    await fillPayment(page, '60.000', 'BANCO-1');
    const confirmation = page.getByRole('form', { name: 'Confirmar el pago' });
    for (const text of [SHOP, '$60.000', 'BANCO-1', 'Saldo de hoy$100.000', 'Saldo después$40.000']) {
      await expect(confirmation).toContainText(text);
    }
    expect(await paymentCount()).toBe(0);
    await page.getByRole('button', { name: 'Confirmar pago' }).dblclick();

    await expect(page.getByRole('status')).toHaveText(
      `Pago de $60.000 registrado. Saldo de ${SHOP}: $40.000.`,
    );
    await expect(accountRow(page)).toContainText('$40.000');
    await expect(movements(page).getByRole('row').filter({ hasText: 'BANCO-1' })).toContainText(
      OPERATOR,
    );
    expect(await paymentCount()).toBe(1);
  });

  test('rechaza una referencia repetida, muestra el pago existente y conserva lo escrito', async ({
    page,
  }) => {
    await database.addMovement(shopId, {
      type: 'CREDIT_PAYMENT',
      amountCop: 25_000,
      reference: 'BANCO-1',
    });
    await openBilling(page);
    await fillPayment(page, '30000', 'banco-1');
    await page.getByRole('button', { name: 'Confirmar pago' }).click();

    await expect(page.getByText(/La referencia BANCO-1 ya está registrada/)).toContainText('$25.000');
    await expect(page.getByLabel('Valor')).toHaveValue('30000');
    expect(await paymentCount()).toBe(1);
  });

  test('un pago mayor que la deuda exige una confirmación adicional', async ({ page }) => {
    await openBilling(page);
    await fillPayment(page, '60,5', 'BANCO-2');
    await expect(page.getByText('Escribe el valor en pesos enteros')).toBeVisible();
    await page.getByLabel('Valor').fill('150.000');
    await page.getByRole('button', { name: 'Continuar' }).click();

    await page.getByRole('button', { name: 'Confirmar pago' }).click();
    expect(await paymentCount()).toBe(0);
    await page.getByLabel(/El valor es mayor que la deuda/).check();
    await page.getByRole('button', { name: 'Confirmar pago' }).click();

    await expect(page.getByRole('status')).toContainText('$50.000 a favor');
    await expect(accountRow(page)).toContainText('$50.000 a favor');
  });

  test('si se corta la conexión no dice que falló ni que se registró', async ({ page }) => {
    await openBilling(page);
    await fillPayment(page, '60.000', 'BANCO-3');
    await page.route('**/facturacion**', (route) =>
      route.request().method() === 'POST' ? route.abort() : route.continue(),
    );
    await page.getByRole('button', { name: 'Confirmar pago' }).click();
    await expect(page.getByText('no sabemos si quedó registrado')).toBeVisible();
    await expect(page.getByLabel('Referencia bancaria')).toHaveValue('BANCO-3');

    await page.unroute('**/facturacion**');
    await page.getByRole('button', { name: 'Continuar' }).click();
    await page.getByRole('button', { name: 'Confirmar pago' }).click();
    await expect(page.getByRole('status')).toContainText('Pago de $60.000 registrado');
    expect(await paymentCount()).toBe(1);
  });

  test('si la sesión terminó, lleva al ingreso y no registra nada', async ({ page }) => {
    await openBilling(page);
    await fillPayment(page, '60.000', 'BANCO-4');
    await page.context().clearCookies();
    await page.getByRole('button', { name: 'Confirmar pago' }).click();

    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
    expect(await paymentCount()).toBe(0);
  });

  test('un administrador corrige un pago con un ajuste y el pago sigue visible', async ({
    page,
  }) => {
    await database.addMovement(shopId, {
      type: 'CREDIT_PAYMENT',
      amountCop: 60_000,
      reference: 'BANCO-ERRADO',
    });
    await openBilling(page, ADMIN);
    await page.getByRole('button', { name: 'Registrar ajuste' }).click();
    await page.getByLabel('Comercio que se ajusta').selectOption({ value: shopId });
    await page.getByLabel('Valor').fill('60.000');
    await page.getByLabel('Sube la deuda').check();
    await page.getByLabel('Motivo').fill('El pago era de <b>otro</b> comercio');
    await page.getByRole('button', { name: 'Continuar' }).click();
    await page.getByRole('button', { name: 'Confirmar ajuste' }).click();

    await expect(page.getByRole('status')).toContainText(`Saldo de ${SHOP}: $100.000.`);
    await expect(movements(page)).toContainText('BANCO-ERRADO');
    await expect(
      movements(page).getByRole('row').filter({ hasText: 'El pago era de <b>otro</b> comercio' }),
    ).toContainText(ADMIN);
  });

  test('descarga el mes y el comercio elegidos, y suma lo mismo que la pantalla', async ({
    page,
    playwright,
    baseURL,
  }) => {
    for (const [reference, amountCop] of [['BANCO-A', 10_000], ['BANCO-B', 20_000]] as const) {
      await database.addMovement(shopId, { type: 'CREDIT_PAYMENT', amountCop, reference });
    }
    await database.addMovement(shopId, {
      type: 'DEBIT_OFFSET',
      amountCop: 7_000,
      createdAt: '2026-10-15T15:00:00.000Z',
    });
    await openBilling(page);
    await page.getByLabel('Comercio', { exact: true }).selectOption({ label: SHOP });
    await expect(page).toHaveURL(/comercio=tienda-demo/);
    await expect(accountRow(page)).toContainText('$77.000');

    const downloading = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Descargar para Excel' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^movimientos-\d{4}-\d{2}-tienda-demo\.csv$/);
    const file = await readFile(await download.path(), 'utf8');
    const total = file
      .trim()
      .split('\r\n')
      .slice(1)
      .map((row) => row.split(';'))
      .reduce((sum, cells) => sum + Number(cells[4]) - Number(cells[5]), 0);
    expect(total).toBe(77_000 - 7_000);
    expect(file).not.toContain('comprador@example.com');

    await page.getByLabel('Mes').selectOption({ label: 'Octubre 2026' });
    await expect(page.getByRole('heading', { name: 'Facturación de Octubre 2026' })).toBeVisible();
    await expect(accountRow(page)).toContainText('$7.000');

    const stranger = await playwright.request.newContext({ baseURL });
    const answer = await stranger.get('/api/facturacion/export', { maxRedirects: 0 });
    expect(answer.status()).toBe(401);
    expect(await answer.text()).not.toContain(SHOP);
    await stranger.dispose();
  });

  test('avisa si un saldo no coincide con sus movimientos', async ({ page }) => {
    await database.pool.query(
      'UPDATE merchants SET current_balance_cop = current_balance_cop + 300 WHERE id = $1',
      [shopId],
    );
    await openBilling(page);

    await expect(page.getByText(`El saldo de ${SHOP} no coincide`).locator('..')).toContainText(
      'una diferencia de $300',
    );
  });
});
