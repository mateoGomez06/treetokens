import { join } from 'node:path';

import { expect, type Page } from '@playwright/test';

const APP_DIR = join(__dirname, '../../..');

export const PANEL_PORT = 3101;
export const PANEL_URL = `http://localhost:${PANEL_PORT}`;
export const WORKER_PORT = 3104;
export const WORKER_URL = `http://localhost:${WORKER_PORT}`;
export const API_PORT = 3105;
export const DATABASE_SUITE = 'browser';

/** Console of the panel. Simulated emails appear here. */
export const PANEL_LOG = join(APP_DIR, 'test-results/panel.log');

/** They exist only in the test database, which is created again on every run. */
export const PASSWORD = 'una frase larga de prueba';
export const ADMIN = 'administradora@example.com';
export const OPERATOR = 'operador@example.com';
export const LEAVING_OPERATOR = 'operador.saliente@example.com';
export const FORGETFUL_OPERATOR = 'operador.olvido@example.com';
export const MERCHANT = 'tienda@example.com';

export async function signIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

export async function openPanel(page: Page, email = OPERATOR, password = PASSWORD): Promise<void> {
  await signIn(page, email, password);
  await expect(page.getByRole('heading', { name: /^Resumen de/ })).toBeVisible();
}
