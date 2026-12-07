// AUTH-08 y A11Y-14: aviso de expiración por inactividad con opción de seguir conectado.
// El reloj del navegador se adelanta con page.clock; la sesión del servidor no cambia.
import { expect, test } from '@playwright/test';
import { signIn, USERS } from './support/session.js';

const MINUTE = 60_000;

test('avisa un minuto antes y permite extender la sesión', async ({ page }) => {
  await page.clock.install();
  await signIn(page, USERS.admin);
  await expect(page).toHaveURL(/\/pages\/users\.html$/);
  await page.waitForLoadState('networkidle'); // la última respuesta de la API reinicia el reloj

  await page.clock.runFor(29 * MINUTE);
  const dialog = page.getByRole('dialog', { name: /Su sesión está por terminar|about to end/ });
  await expect(dialog).toBeVisible();

  await dialog.locator('[data-action="extend-session"]').click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/pages\/users\.html$/);
});

test('al vencer la sesión vuelve al inicio de sesión con un aviso', async ({ page, context }) => {
  await page.clock.install();
  await signIn(page, USERS.admin);
  await expect(page).toHaveURL(/\/pages\/users\.html$/);

  await page.waitForLoadState('networkidle');
  await context.clearCookies(); // el servidor ya no reconoce la sesión
  await page.clock.runFor(30 * MINUTE);
  await expect(page).toHaveURL(/\/\?next=%2Fpages%2Fusers\.html$/);
  await expect(page.locator('.toast')).toContainText(
    /Su sesión terminó por inactividad|due to inactivity/,
  );
});
