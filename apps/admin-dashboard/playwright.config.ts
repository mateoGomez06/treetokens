import { defineConfig } from '@playwright/test';

import { PANEL_URL } from './tests/e2e/support/panel';

export default defineConfig({
  testDir: './tests/e2e',
  // The tests share one database, and some of them change it for everybody.
  workers: 1,
  forbidOnly: process.env.CI !== undefined,
  reporter: [['list']],
  use: {
    baseURL: PANEL_URL,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    locale: 'es-CO',
    // Far from Colombia on purpose: the panel must show Colombian time anyway.
    timezoneId: 'Asia/Tokyo',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'tsx tests/e2e/support/start-panel.ts',
    url: `${PANEL_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
