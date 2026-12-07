// Ayudas compartidas por los flujos E2E.
import { expect } from '@playwright/test';
import { E2E_ENV } from './e2e-env.js';

/** Correos de la semilla de usuarios (backend/src/db/seeds/0001-users.js y 0002-catalogs.js). */
export const USERS = Object.freeze({
  admin: 'admin@ucenfotec.ac.cr',
  curriculum: 'curricular@ucenfotec.ac.cr',
  rector: 'rectoria@ucenfotec.ac.cr',
  viceRector: 'vicerrectoria@ucenfotec.ac.cr',
  softwareDirector: 'direccion.soft@ucenfotec.ac.cr',
});

/** Inicia sesión con correo y contraseña desde la pantalla de inicio (RF-002). */
export async function signIn(page, email, password = E2E_ENV.SEED_USER_PASSWORD) {
  await page.goto('/');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  const response = page.waitForResponse((res) => res.url().endsWith('/api/v1/auth/login'));
  await page.locator('[data-form="login"] [type="submit"]').click();
  if ((await response).ok()) await page.waitForURL((url) => url.pathname !== '/');
}

/** Cierra la sesión desde el menú de usuario (AUTH-20). */
export async function signOut(page) {
  await page.locator('.user-menu__toggle').click();
  await page.locator('.user-menu__panel [data-action="logout"]').click();
  await expect(page).toHaveURL(/\/(\?.*)?$/);
}
