// Internacionalización español/inglés (RF-044, 20-INTERNATIONALIZATION.md).
// Los textos salen de /i18n/<idioma>.json; el HTML en español es solo el contenido inicial (I18N-03).
import { LANGUAGES } from '/shared/domain/constants.js';

const STORAGE_KEY = 'sgc.language';
const DEFAULT_LANGUAGE = 'es'; // I18N-04: español aunque el navegador esté en otro idioma
const LOCALES = Object.freeze({ es: 'es-CR', en: 'en-US' });
const TIME_ZONE = 'America/Costa_Rica';

let language = DEFAULT_LANGUAGE;
let dictionary = {};
const listeners = new Set();

function lookup(key) {
  let node = dictionary;
  for (const part of key.split('.')) {
    node = node?.[part];
  }
  return typeof node === 'string' ? node : undefined;
}

function interpolate(text, params = {}) {
  return text.replace(/\{(\w+)\}/g, (marker, name) =>
    name in params ? String(params[name]) : marker,
  );
}

/**
 * Traduce una clave con marcadores {param}. Una clave inexistente se muestra tal cual (I18N-21).
 * @param {string} key Por ejemplo 'users.list.title'.
 * @param {Record<string, string | number>} [params]
 */
export function t(key, params) {
  const text = lookup(key);
  return text === undefined ? key : interpolate(text, params);
}

/** Indica si la clave existe en el diccionario activo. */
export function hasTranslation(key) {
  return lookup(key) !== undefined;
}

/** Texto según cantidad: usa las claves `<key>.one` y `<key>.other` con Intl.PluralRules (I18N-10). */
export function tPlural(key, count, params = {}) {
  const category = new Intl.PluralRules(LOCALES[language]).select(count);
  const pluralKey = hasTranslation(`${key}.${category}`) ? `${key}.${category}` : `${key}.other`;
  return t(pluralKey, { ...params, count: formatNumber(count) });
}

/** Mensaje de un error de campo o de la API a partir de su código estable (I18N-08). */
export function translateError({ code, params }) {
  return hasTranslation(`errors.${code}`) ? t(`errors.${code}`, params) : t('errors.unknown_error');
}

export function getLanguage() {
  return language;
}

export function formatNumber(value) {
  return new Intl.NumberFormat(LOCALES[language]).format(value);
}

export function formatDate(value) {
  if (!value) return '';
  // Las fechas sin hora (YYYY-MM-DD) se muestran tal cual, sin desplazarlas por la zona horaria.
  const isDateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Intl.DateTimeFormat(LOCALES[language], {
    dateStyle: 'medium',
    timeZone: isDateOnly ? 'UTC' : TIME_ZONE,
  }).format(new Date(value));
}

export function formatDateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(LOCALES[language], {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: TIME_ZONE,
  }).format(new Date(value));
}

function applyAttributes(element) {
  // Formato: data-i18n-attr="placeholder:clave.uno,aria-label:clave.dos"
  for (const pair of element.dataset.i18nAttr.split(',')) {
    const [attribute, key] = pair.split(':').map((part) => part.trim());
    element.setAttribute(attribute, t(key));
  }
}

/**
 * Aplica las traducciones a los elementos marcados: data-i18n reemplaza el texto del elemento (que
 * no debe tener hijos con iconos) y data-i18n-attr traduce atributos.
 * @param {ParentNode} [root]
 */
export function applyTranslations(root = document) {
  for (const element of root.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const element of root.querySelectorAll('[data-i18n-attr]')) {
    applyAttributes(element);
  }
}

function readStoredLanguage() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // almacenamiento bloqueado: se usa el idioma por defecto
  }
}

function storeLanguage(value) {
  try {
    localStorage.setItem(STORAGE_KEY, value); // preferencia no sensible (JS-19, PV-20)
  } catch {
    // Sin almacenamiento la preferencia solo dura esta página; no afecta el funcionamiento.
  }
}

async function loadDictionary(target) {
  const response = await fetch(`/i18n/${target}.json`);
  if (!response.ok) throw new Error(`No se pudo cargar el diccionario ${target}`);
  return response.json();
}

/**
 * Cambia el idioma sin recargar ni perder lo digitado (I18N-05): carga el diccionario, actualiza
 * <html lang>, vuelve a traducir el documento y avisa a los suscriptores para re-renderizar lo dinámico.
 * @param {string} target 'es' o 'en'.
 */
export async function setLanguage(target) {
  const next = LANGUAGES.includes(target) ? target : DEFAULT_LANGUAGE;
  dictionary = await loadDictionary(next);
  language = next;
  storeLanguage(next);
  document.documentElement.lang = next; // I18N-06
  applyTranslations();
  for (const button of document.querySelectorAll('[data-action="set-language"]')) {
    button.setAttribute('aria-pressed', String(button.dataset.language === next));
  }
  for (const radio of document.querySelectorAll('input[name="userLanguage"]')) {
    radio.checked = radio.value === next;
  }
  for (const listener of listeners) listener(next);
}

/** Suscribe una función que se llama después de cada cambio de idioma. Devuelve cómo cancelarla. */
export function onLanguageChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Carga inicial: preferencia del usuario autenticado, luego la guardada en el navegador, luego español.
 * @param {string} [preferredLanguage] Valor de /auth/me.
 */
export function initI18n(preferredLanguage) {
  return setLanguage(preferredLanguage ?? readStoredLanguage() ?? DEFAULT_LANGUAGE);
}
