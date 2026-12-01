// U-03, U-05 · Formulario de usuario compartido por alta y edición (RF-003, RF-004, RF-005): solo DOM.
import { clearFieldErrors, fillSelect, showFieldErrors } from '../../core/dom.js';
import { onLanguageChange, t, tPlural } from '../../core/i18n.js';
import { ROLES } from '/shared/domain/constants.js';
import { calculateAge } from '/shared/validation/user-rules.js';
import { PASSWORD_MISMATCH, validatePhotoFile } from './user-form.rules.js';

// Controles cuyo `name` coincide con el campo de la API (HTML §5); la escuela y la contraseña se leen aparte.
const TEXT_FIELDS = Object.freeze([
  'firstName',
  'lastName',
  'nationalId',
  'email',
  'personalEmail',
  'phone',
  'birthDate',
  'sex',
  'role',
]);

/** RF-003 CA4: la edad se calcula al digitar la fecha; el Administrador no la escribe. */
function renderAge(form) {
  const age = calculateAge(form.elements.birthDate.value, new Date());
  form.elements.age.value = age === null || age < 0 ? '' : tPlural('users.form.ageYears', age);
}

/** RF-004 CA3: la escuela solo se muestra (y se exige) para el Director de Escuela. */
function syncSchoolField(form) {
  const isDirector = form.elements.role.value === ROLES.SCHOOL_DIRECTOR;
  form.querySelector('[data-school-field]').hidden = !isDirector;
}

function syncPasswordToggle(form) {
  const button = form.querySelector('[data-action="toggle-password"]');
  const isVisible = form.elements.password.type === 'text';
  button.setAttribute('aria-pressed', String(isVisible));
  button.setAttribute(
    'aria-label',
    t(isVisible ? 'auth.login.hidePassword' : 'auth.login.showPassword'),
  );
}

/** Fotografía si hay una (guardada o recién elegida); si no, las iniciales de lo digitado. */
function renderAvatar(form, photoUrl) {
  const avatar = form.querySelector('[data-photo]');
  if (!photoUrl) {
    const { firstName, lastName } = form.elements;
    avatar.textContent =
      `${firstName.value.trim()[0] ?? ''}${lastName.value.trim()[0] ?? ''}`.toUpperCase();
    return;
  }
  const image = document.createElement('img');
  image.className = 'avatar avatar--lg object-fit-cover';
  image.alt = ''; // decorativa: el contenedor ya es aria-hidden
  image.src = photoUrl;
  avatar.replaceChildren(image);
}

function renderErrors(form, errors) {
  showFieldErrors(form, errors);
  // showFieldErrors traduce con errors.<code>; la confirmación usa la clave propia del módulo.
  if (errors.some((error) => error.code === PASSWORD_MISMATCH)) {
    form.elements.passwordConfirmation.nextElementSibling.textContent = t(
      'users.form.passwordMismatch',
    );
  }
}

function readForm(form) {
  const values = Object.fromEntries(
    TEXT_FIELDS.map((field) => [field, form.elements[field].value.trim()]),
  );
  const isDirector = values.role === ROLES.SCHOOL_DIRECTOR;
  return {
    values: {
      ...values,
      ...(isDirector && { schoolId: form.elements.schoolId.value }),
      password: form.elements.password.value,
    },
    passwordConfirmation: form.elements.passwordConfirmation.value, // no se envía al servidor
    photo: form.elements.photo.files[0] ?? null,
  };
}

/**
 * Conecta el comportamiento del formulario. Los errores se guardan como códigos y se vuelven a
 * traducir al cambiar de idioma sin tocar lo digitado (I18N-05, RF-044 CA2).
 * @param {HTMLFormElement} form
 */
export function mountUserForm(form) {
  let errors = [];
  let savedPhotoUrl = null;
  let previewUrl = null;

  const refreshAvatar = () => renderAvatar(form, previewUrl ?? savedPhotoUrl);

  function setErrors(nextErrors) {
    errors = nextErrors;
    renderErrors(form, errors);
  }

  function handlePhotoSelected() {
    const file = form.elements.photo.files[0] ?? null;
    const error = validatePhotoFile(file);
    previewUrl = file && !error ? URL.createObjectURL(file) : null;
    refreshAvatar();
    if (error) setErrors([...errors, error]);
  }

  form.addEventListener('input', (event) => {
    const { name } = event.target;
    // Solo se retira el error del campo que se está corrigiendo; los demás siguen visibles.
    errors = errors.filter((error) => error.field !== name);
    clearFieldErrors(event.target.closest('fieldset') ?? event.target.parentElement);
    if (name === 'role') syncSchoolField(form);
    if (name === 'birthDate') renderAge(form);
    if (name === 'photo') handlePhotoSelected();
    else if (name === 'firstName' || name === 'lastName') refreshAvatar();
  });
  form.addEventListener('click', (event) => {
    if (!event.target.closest('[data-action="toggle-password"]')) return;
    form.elements.password.type = form.elements.password.type === 'text' ? 'password' : 'text';
    syncPasswordToggle(form);
  });
  onLanguageChange(() => {
    renderErrors(form, errors);
    renderAge(form);
    syncPasswordToggle(form);
  });
  syncSchoolField(form);
  renderAge(form);
  refreshAvatar();

  return Object.freeze({
    read: () => readForm(form),
    setErrors,
    /** @param {{ id: string, name: string }[]} schools */
    setSchools(schools) {
      fillSelect(
        form.elements.schoolId,
        schools.map(({ id, name }) => ({ value: id, label: name })),
      );
    },
    /** RF-005 CA2: precarga los datos; la contraseña queda vacía (CA3). */
    fill(user) {
      for (const field of TEXT_FIELDS) form.elements[field].value = user[field] ?? '';
      form.elements.schoolId.value = user.schoolId ?? '';
      syncSchoolField(form);
      renderAge(form);
      refreshAvatar();
    },
    /** Fotografía guardada en el servidor (o null); habilita la acción de quitarla. */
    setSavedPhoto(photoUrl) {
      savedPhotoUrl = photoUrl;
      const removeButton = form.querySelector('[data-action="remove-photo"]');
      if (removeButton) removeButton.hidden = !photoUrl;
      refreshAvatar();
    },
  });
}
