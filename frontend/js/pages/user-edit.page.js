// U-05 · Edición de usuario: precarga, mismas validaciones del registro y contraseña opcional (RF-005).
import { ApiError } from '../core/api-client.js';
import { getQueryParam, setBusy, setFieldText } from '../core/dom.js';
import { onLanguageChange, t } from '../core/i18n.js';
import { queueNotice, showNotice } from '../core/notify.js';
import { handleApiError, requireSession } from '../core/session.js';
import { validateUserForm } from '../features/users/user-form.rules.js';
import { mountUserForm } from '../features/users/user-form.view.js';
import {
  deleteUserPhoto,
  getUser,
  listSchools,
  updateUser,
  uploadUserPhoto,
  userPhotoUrl,
} from '../features/users/users.api.js';

const LIST_PATH = '/pages/users.html';
const userId = getQueryParam('id');
const form = document.querySelector('[data-form="user"]');
const submitButton = form.querySelector('[type="submit"]');

// Estado de la página: el usuario tal como está guardado, para enviar solo lo que cambió.
let user = null;
let schoolName = null;

function showState(state) {
  for (const panel of document.querySelectorAll('[data-state-panel]')) {
    panel.hidden = panel.dataset.statePanel !== state;
  }
}

function renderHeader() {
  const fullName = `${user.firstName} ${user.lastName}`;
  setFieldText(document, 'userName', fullName);
  setFieldText(document, 'userRole', t(`domain.role.${user.role}`));
  setFieldText(document, 'userSummary', [fullName, schoolName].filter(Boolean).join(' · '));
  for (const element of document.querySelectorAll('[data-user-loaded]')) element.hidden = false;
}

/** La marca de versión evita que el navegador muestre una fotografía anterior en caché. */
function savedPhotoUrl() {
  return user.hasPhoto ? `${userPhotoUrl(user.id)}?v=${encodeURIComponent(user.updatedAt)}` : null;
}

/** Campos cuyo valor difiere del guardado. La contraseña vacía no se envía (RF-005 CA3). */
function changedFields(values) {
  return Object.fromEntries(
    Object.entries(values).filter(([field, value]) =>
      field === 'password' ? value !== '' : value !== (user[field] ?? ''),
    ),
  );
}

async function loadUser() {
  showState('loading');
  try {
    const [{ data }, schools] = await Promise.all([getUser(userId), listSchools()]);
    user = data;
    schoolName = schools.find((school) => school.id === user.schoolId)?.name ?? null;
    userForm.setSchools(schools);
    userForm.fill(user);
    userForm.setSavedPhoto(savedPhotoUrl());
    renderHeader();
    showState('ready');
  } catch (error) {
    showState('error');
    handleApiError(error);
  }
}

async function saveChanges(changes, photo) {
  if (Object.keys(changes).length > 0) user = (await updateUser(user.id, changes)).data;
  if (photo) await uploadUserPhoto(user.id, photo);
  queueNotice('success', 'users.updated');
  window.location.assign(LIST_PATH);
}

async function handleSubmit(event) {
  event.preventDefault();
  const input = userForm.read();
  const changes = changedFields(input.values);
  // El rol y la escuela vigentes siempre se validan juntos (RF-004 CA3), aunque no hayan cambiado.
  const values = { ...changes, role: input.values.role, schoolId: input.values.schoolId };
  const errors = validateUserForm({ ...input, values }, { today: new Date(), partial: true });
  userForm.setErrors(errors);
  if (errors.length > 0) return;

  setBusy(submitButton, true);
  try {
    await saveChanges(changes, input.photo);
  } catch (error) {
    setBusy(submitButton, false);
    handleApiError(error, { form }); // lo digitado se conserva (RNF-023)
    if (error instanceof ApiError) userForm.setErrors(error.errors);
  }
}

async function handleRemovePhoto(button) {
  setBusy(button, true);
  try {
    await deleteUserPhoto(user.id);
    user = { ...user, hasPhoto: false };
    userForm.setSavedPhoto(null);
    showNotice('success', t('users.form.photoRemoved'), { closeLabel: t('common.closeNotice') });
  } catch (error) {
    handleApiError(error);
  } finally {
    setBusy(button, false);
  }
}

await requireSession({ permission: 'users:manage' });
const userForm = mountUserForm(form);

form.addEventListener('submit', handleSubmit);
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (button?.dataset.action === 'remove-photo') handleRemovePhoto(button);
  if (button?.dataset.action === 'retry-load') loadUser();
});
onLanguageChange(() => {
  if (user) renderHeader();
});
await loadUser();
