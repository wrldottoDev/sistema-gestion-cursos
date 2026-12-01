// Pruebas E2E de los flujos críticos con Playwright (docs/standards/16-TESTING.md, TEST-15).
// Levanta el servidor sobre una base de datos MongoDB de prueba que se recrea en cada ejecución.
import { defineConfig } from '@playwright/test';
import { E2E_ENV } from './e2e/support/e2e-env.js';

// Navegador: Google Chrome instalado (canal 'chrome') o cualquier Chromium indicado en E2E_BROWSER_PATH.
const browserPath = process.env.E2E_BROWSER_PATH;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1, // los flujos comparten la misma base de datos
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: E2E_ENV.APP_BASE_URL,
    locale: 'es-CR',
    trace: 'retain-on-failure',
    ...(browserPath ? { launchOptions: { executablePath: browserPath } } : { channel: 'chrome' }),
  },
  webServer: {
    command: 'node e2e/support/serve.js',
    url: E2E_ENV.APP_BASE_URL,
    env: E2E_ENV,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
