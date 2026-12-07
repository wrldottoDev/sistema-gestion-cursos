// Flujo crítico del curso (TEST-15): el Director lo crea en los 8 pasos y lo envía; Desarrollo
// Curricular lo revisa, genera el código y lo aprueba; la consulta lo encuentra con filtros.
import { expect, test } from '@playwright/test';
import { signIn, signOut, USERS } from './support/session.js';

const COURSE_NAME = `Pruebas de extremo a extremo ${Date.now()}`;
const form = (page) => page.locator('[data-form="course"]');
const field = (page, name) => form(page).locator(`[name="${name}"]`);

async function nextStep(page, step) {
  await form(page).locator('[data-step-action="next"]').click();
  await expect(page).toHaveURL(new RegExp(`/pages/course-form-${step}\\.html\\?id=`));
}

async function selectFirstOption(page, name) {
  await expect(field(page, name).locator('option')).not.toHaveCount(1);
  await field(page, name).selectOption({ index: 1 });
}

async function fillCourse(page) {
  await page.goto('/pages/course-form-identification.html');
  await field(page, 'name').fill(COURSE_NAME);
  await field(page, 'codeRequested').check();
  await nextStep(page, 'classification');

  for (const name of ['topicId', 'sfiaAreaId', 'learningMethodologyId', 'complexityLevel']) {
    await selectFirstOption(page, name);
  }
  // "No tiene" certificación: la casa certificadora deja de ser obligatoria (RN-25).
  await expect(field(page, 'certificationId').locator('option')).not.toHaveCount(1);
  await field(page, 'certificationId').selectOption({ label: 'No tiene' });
  await nextStep(page, 'workload');

  await field(page, 'credits').fill('3');
  await field(page, 'classHours').fill('48');
  await field(page, 'extraClassHours').fill('96');
  await form(page).locator('input[name="modality"][value="online_synchronous"]').check();
  await nextStep(page, 'texts');

  await field(page, 'powerCampusName').fill('Pruebas E2E');
  await field(page, 'shortDescription').fill('Curso para automatizar pruebas de punta a punta.');
  await field(page, 'metaDescription').fill('Aprenda a automatizar pruebas de punta a punta.');
  await field(page, 'longDescription').fill('Diseño y ejecución de pruebas E2E con navegadores.');
  await nextStep(page, 'competency');

  await field(page, 'competency').fill('Automatiza pruebas de aplicaciones web.');
  await field(page, 'specificCapabilities').fill('Escribe y mantiene pruebas E2E.');
  await field(page, 'requiredPrerequisites').fill('Programación básica.');
  await field(page, 'desiredPrerequisites').fill('Conocimientos de HTML.');
  await field(page, 'entryProfile').fill('Estudiantes de ingeniería.');
  await field(page, 'exitProfile').fill('Profesionales que automatizan pruebas.');
  await field(page, 'keywords').fill('pruebas, automatización,');
  await nextStep(page, 'program');

  await form(page).locator('input[name="ecommerce.isOpen"][value="false"]').check();
  await field(page, 'metadata').fill('Curso de prueba E2E.');
  await nextStep(page, 'attachments');
  await nextStep(page, 'review');
}

test('RF-030 a RF-034: el curso se crea, se envía, recibe código y se aprueba', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, USERS.softwareDirector);
  await expect(page).toHaveURL(/\/pages\/my-courses\.html$/);
  await fillCourse(page);

  await page.locator('[data-action="ready-to-submit"]').click();
  await page.locator('[data-action="confirm-submit"]').click();
  await expect(page).toHaveURL(/\/pages\/course-submitted\.html/);
  await signOut(page);

  await signIn(page, USERS.curriculum);
  await page.goto('/pages/review-inbox.html');
  await page.getByRole('link', { name: COURSE_NAME }).click();
  await expect(page).toHaveURL(/\/pages\/course-review\.html\?id=/);

  // RF-032: la propuesta llena el campo y se guarda al confirmarla.
  const codeForm = page.locator('[data-form="course-code"]');
  await page.locator('[data-action="generate-code"]').click();
  await expect(codeForm.locator('input')).not.toHaveValue('');
  await codeForm.locator('[type="submit"]').click();
  await expect(page.locator('[data-bs-target="#approve-course-modal"]')).toBeEnabled();

  // RF-033: aprobación con confirmación.
  await page.locator('[data-bs-target="#approve-course-modal"]').click();
  await page.locator('#approve-course-modal [data-action="approve-course"]').click();
  await expect(page.locator('#approve-course-modal')).toBeHidden();
  await expect(page.locator('[data-bs-target="#approve-course-modal"]')).toBeHidden();

  // Consulta con filtros: el curso aprobado aparece al filtrar por estado y nombre.
  await page.goto('/pages/courses.html');
  await page.locator('[data-form="course-filters"] [name="q"]').fill(COURSE_NAME);
  await page.locator('[data-form="course-filters"] [name="status"]').selectOption('approved');
  const row = page.getByRole('row', { name: new RegExp(COURSE_NAME) });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Aprobado');
});
