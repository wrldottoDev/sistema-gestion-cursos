// Utilidades del DOM compartidas por las vistas. Nunca insertan HTML con datos (JS-09).
import { translateError } from './i18n.js';

/** Retrasa la ejecución hasta que pasen `delayMs` sin nuevas llamadas (búsquedas, JS-16). */
export function debounce(callback, delayMs) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => callback(...args), delayMs);
  };
}

/** Icono decorativo del sprite (/img/icons.svg) como <svg><use>. */
export function createIcon(id) {
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(svgNs, 'use');
  use.setAttribute('href', `/img/icons.svg#${id}`);
  svg.append(use);
  return svg;
}

/** Clona el contenido de <template data-template="name"> y devuelve su primer elemento. */
export function cloneTemplate(name, root = document) {
  const template = root.querySelector(`template[data-template="${name}"]`);
  return template.content.firstElementChild.cloneNode(true);
}

/** Escribe texto en el descendiente marcado con data-field="name". */
export function setFieldText(root, name, text) {
  const element = root.querySelector(`[data-field="${name}"]`);
  if (element) element.textContent = text ?? '';
}

/** Deshabilita el control que disparó una petición para evitar envíos dobles (JS-14). */
export function setBusy(control, isBusy) {
  control.disabled = isBusy;
  control.setAttribute('aria-busy', String(isBusy));
}

/**
 * Reemplaza las opciones de un <select> conservando la primera (marcador "Seleccione…").
 * @param {HTMLSelectElement} select
 * @param {{ value: string, label: string }[]} options
 * @param {string} [selected]
 */
export function fillSelect(select, options, selected = select.value) {
  const placeholder = select.querySelector('option[value=""]');
  const elements = options.map(({ value, label }) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  });
  select.replaceChildren(...(placeholder ? [placeholder] : []), ...elements);
  select.value = selected ?? '';
}

function errorElementFor(control) {
  const id = `${control.id || control.name}-error`;
  let element = document.getElementById(id);
  if (!element) {
    element = document.createElement('div');
    element.id = id;
    element.className = 'invalid-feedback d-block';
    // Radios, casillas y campos con botón adjunto muestran el error después de su contenedor.
    const anchor =
      control.closest('.password-field, .input-group, fieldset') ??
      control.closest('.form-check') ??
      control;
    anchor.insertAdjacentElement('afterend', element);
  }
  return element;
}

function describedByWithout(control, id) {
  return (control.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((part) => part && part !== id);
}

/** Quita los mensajes y marcas de error de un formulario. */
export function clearFieldErrors(form) {
  for (const control of form.querySelectorAll('[aria-invalid="true"]')) {
    const errorId = `${control.id || control.name}-error`;
    control.classList.remove('is-invalid');
    control.removeAttribute('aria-invalid');
    const describedBy = describedByWithout(control, errorId);
    if (describedBy.length > 0) control.setAttribute('aria-describedby', describedBy.join(' '));
    else control.removeAttribute('aria-describedby');
    document.getElementById(errorId)?.remove();
  }
}

/**
 * Muestra cada error junto a su campo (RNF-029) y mueve el foco al primero (RF-030 CA2).
 * Se puede volver a llamar con la misma lista al cambiar de idioma (I18N-05).
 * @param {HTMLFormElement} form
 * @param {{ field: string, code: string, params?: object }[]} errors
 * @returns {{ field: string, code: string }[]} Errores sin campo en el formulario, para mostrarlos aparte.
 */
export function showFieldErrors(form, errors) {
  clearFieldErrors(form);
  const unmatched = [];
  let firstInvalid = null;
  for (const error of errors) {
    const control = form.elements[error.field];
    const target = control instanceof RadioNodeList ? control[0] : control;
    if (!target) {
      unmatched.push(error);
      continue;
    }
    const errorElement = errorElementFor(target);
    errorElement.textContent = translateError(error);
    target.classList.add('is-invalid');
    target.setAttribute('aria-invalid', 'true');
    target.setAttribute(
      'aria-describedby',
      [...describedByWithout(target, errorElement.id), errorElement.id].join(' '),
    );
    firstInvalid ??= target;
  }
  firstInvalid?.focus();
  return unmatched;
}

/** Lee un parámetro de la URL actual (por ejemplo ?id=...). */
export function getQueryParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}
