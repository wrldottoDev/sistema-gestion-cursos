// Flujos de sesión: inicio con correo y contraseña, vista inicial por rol, cierre de sesión e idioma.
import { expect, test } from '@playwright/test';
import { signIn, signOut, USERS } from './support/session.js';

test('RF-002 CA2: credenciales incorrectas muestran un mensaje genérico', async ({ page }) => {
  await signIn(page, USERS.admin, 'Incorrecta123');
  await expect(page.locator('[data-login-alert]')).toBeVisible();
  await expect(page.locator('[data-login-alert]')).toContainText('Correo o contraseña incorrectos');
  await expect(page).toHaveURL(/\/$/);
});

test('RF-002 CA1: cada rol llega a su vista inicial y puede cerrar sesión', async ({ page }) => {
  await signIn(page, USERS.admin);
  await expect(page).toHaveURL(/\/pages\/users\.html$/);
  await expect(page.locator('.user-menu__email')).toHaveText(USERS.admin);

  await signOut(page);
  await expect(page.locator('.toast')).toContainText('Cerró sesión correctamente');

  // Sin sesión, una página interna vuelve al inicio de sesión conservando la ruta.
  await page.goto('/pages/users.html');
  await expect(page).toHaveURL(/\/\?next=%2Fpages%2Fusers\.html$/);

  // Los demás roles llegan a Cursos (el Director a Mis cursos: ver course-flow.spec.js).
  await signIn(page, USERS.viceRector);
  await expect(page).toHaveURL(/\/pages\/courses\.html$/);
});

test('RF-008: una página sin permiso lleva a acceso denegado', async ({ page }) => {
  await signIn(page, USERS.rector);
  await expect(page).toHaveURL(/\/pages\/courses\.html$/);
  await page.goto('/pages/users.html');
  await expect(page).toHaveURL(/\/pages\/access-denied\.html$/);
});

test('RF-044: el idioma elegido se aplica y se recuerda al volver a entrar', async ({ page }) => {
  await signIn(page, USERS.admin);
  await expect(page).toHaveURL(/\/pages\/users\.html$/);
  await page.locator('.app-topbar [data-action="set-language"][data-language="en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.app-sidebar__list')).toContainText('Users');

  await signOut(page);
  await signIn(page, USERS.admin);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.user-menu__panel [data-action="logout"]')).toHaveText(/Sign out/);

  // Deja la preferencia como estaba para las demás pruebas.
  await page.locator('.app-topbar [data-action="set-language"][data-language="es"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
});
