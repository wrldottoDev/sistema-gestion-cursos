// U-03 · Registro de usuario con rol único y fotografía opcional (RF-003, RF-004, RN-20).
import { ApiError } from '../core/api-client.js';
import { setBusy } from '../core/dom.js';
import { queueNotice } from '../core/notify.js';
import { handleApiError, requireSession } from '../core/session.js';
import { validateUserForm } from '../features/users/user-form.rules.js';
import { mountUserForm } from '../features/users/user-form.view.js';
import { createUser, listSchools, uploadUserPhoto } from '../features/users/users.api.js';

const LIST_PATH = '/pages/users.html';
const form = document.querySelector('[data-form="user"]');
const submitButton = form.querySelector('[type="submit"]');

await requireSession({ permission: 'users:manage' });
const userForm = mountUserForm(form);

/** RF-003 CA3: el usuario ya existe; si la fotografía falla se puede adjuntar de nuevo al editarlo. */
async function savePhotoAndLeave(userId, photo) {
  try {
    if (photo) await uploadUserPhoto(userId, photo);
    queueNotice('success', 'users.created');
    window.location.assign(LIST_PATH);
  } catch {
    queueNotice('error', 'users.form.photoNotSaved');
    window.location.assign(`/pages/user-edit.html?id=${encodeURIComponent(userId)}`);
  }
}

async function handleSubmit(event) {
  event.preventDefault();
  const input = userForm.read();
  const errors = validateUserForm(input, { today: new Date() });
  userForm.setErrors(errors);
  if (errors.length > 0) return;

  setBusy(submitButton, true);
  try {
    const { data } = await createUser(input.values);
    await savePhotoAndLeave(data.id, input.photo);
  } catch (error) {
    setBusy(submitButton, false);
    handleApiError(error, { form }); // lo digitado se conserva (RNF-023)
    if (error instanceof ApiError) userForm.setErrors(error.errors);
  }
}

form.addEventListener('submit', handleSubmit);
try {
  userForm.setSchools(await listSchools());
} catch (error) {
  handleApiError(error); // sin escuelas se pueden registrar los demás roles
}
