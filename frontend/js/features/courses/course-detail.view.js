// C-05, C-06 · Vista completa de un curso, compartida por el detalle y la revisión (RF-040, RF-031 CA2): solo DOM.
import { cloneTemplate } from '../../core/dom.js';
import { formatDate, formatDateTime, formatNumber, t } from '../../core/i18n.js';
import { catalogItemName } from './course-catalogs.js';
import { attachmentUrl } from './courses.api.js';
import { courseLinks, courseTitle, renderStatusBadge, setFieldTexts } from './courses.view.js';

const root = document.querySelector('[data-course-detail]');

const BYTES_PER_KB = 1024;
const POWER_CAMPUS_STATUSES = Object.freeze(['approved', 'in_production']);
// Textos libres que se muestran tal cual.
const PLAIN_FIELDS = Object.freeze([
  'name',
  'credits',
  'classHours',
  'extraClassHours',
  'powerCampusName',
  'metaDescription',
  'shortDescription',
  'longDescription',
  'competency',
  'specificCapabilities',
  'requiredPrerequisites',
  'desiredPrerequisites',
  'entryProfile',
  'exitProfile',
  'metadata',
]);

const isMissing = (value) => value === null || value === undefined || value === '';
const textOrNone = (value) => (isMissing(value) ? t('common.none') : String(value));
const yesNo = (value) =>
  isMissing(value) ? t('common.none') : t(value ? 'common.yes' : 'common.no');
const domainLabel = (group, value) =>
  isMissing(value) ? t('common.none') : t(`domain.${group}.${value}`);

function ecommerceLabel(ecommerce) {
  if (!ecommerce) return t('common.none');
  if (!ecommerce.isOpen || !ecommerce.startDate || !ecommerce.endDate)
    return yesNo(ecommerce.isOpen);
  return t('courses.detail.ecommerceOpen', {
    start: formatDate(ecommerce.startDate),
    end: formatDate(ecommerce.endDate),
  });
}

function codeLabel(course) {
  if (course.code) return course.code;
  return t(course.codeRequested ? 'courses.detail.codeRequestedPending' : 'courses.codePending');
}

/** Valor visible de cada campo del glosario (data-field del maquetado → texto). */
function fieldValues(course, catalogs) {
  const nameOf = (catalogKey, id) => textOrNone(catalogItemName(catalogs[catalogKey], id));
  return {
    ...Object.fromEntries(PLAIN_FIELDS.map((field) => [field, textOrNone(course[field])])),
    code: codeLabel(course),
    school: nameOf('schools', course.schoolId),
    codeRequested: yesNo(course.codeRequested),
    createdBy: course.createdByName ?? t('common.deletedUser'), // PV-26: solo el nombre
    createdAt: formatDateTime(course.createdAt),
    sfiaArea: nameOf('sfia-areas', course.sfiaAreaId),
    topic: nameOf('topics', course.topicId),
    learningMethodology: nameOf('learning-methodologies', course.learningMethodologyId),
    complexityLevel: domainLabel('complexityLevel', course.complexityLevel),
    certification: nameOf('certifications', course.certificationId),
    certifyingBody: nameOf('certifying-bodies', course.certifyingBodyId),
    modality: domainLabel('modality', course.modality),
    totalHours: isMissing(course.totalHours)
      ? t('common.none')
      : t('courses.detail.totalHoursValue', { hours: course.totalHours }), // RN-16
    keywords: textOrNone(course.keywords.join(', ')),
    belongsToProgram:
      course.belongsToProgram && course.programName
        ? t('courses.detail.programValue', { name: course.programName })
        : yesNo(course.belongsToProgram),
    ecommerce: ecommerceLabel(course.ecommerce),
    currency: domainLabel('currency', course.currency),
    metadataUpdatedAt: textOrNone(formatDateTime(course.metadataUpdatedAt)),
  };
}

function formatFileSize(bytes) {
  const kilobytes = bytes / BYTES_PER_KB;
  if (kilobytes < BYTES_PER_KB) {
    return t('courses.detail.fileSize.kb', {
      size: formatNumber(Math.max(1, Math.round(kilobytes))),
    });
  }
  const megabytes = Math.round((kilobytes / BYTES_PER_KB) * 10) / 10;
  return t('courses.detail.fileSize.mb', { size: formatNumber(megabytes) });
}

function createAttachmentItem(courseId, attachment) {
  const item = cloneTemplate('attachment-item');
  setFieldTexts(item, 'fileName', attachment.fileName);
  setFieldTexts(
    item,
    'fileMeta',
    `${formatFileSize(attachment.size)} · ${formatDateTime(attachment.uploadedAt)}`,
  );
  const link = item.querySelector('[data-link="download"]');
  link.href = attachmentUrl(courseId, attachment.id);
  link.setAttribute(
    'aria-label',
    t('courses.detail.downloadAttachment', { name: attachment.fileName }),
  );
  return item;
}

function renderAttachments(course) {
  for (const list of root.querySelectorAll('[data-attachments]')) {
    list.replaceChildren(
      ...course.attachments.map((attachment) => createAttachmentItem(course.id, attachment)),
    );
  }
  for (const note of root.querySelectorAll('[data-no-attachments]')) {
    note.hidden = course.attachments.length > 0;
  }
  setFieldTexts(root, 'attachmentCount', String(course.attachments.length));
}

/**
 * Historial de estados y de código en orden cronológico. La API entrega el id de quien hizo cada cambio,
 * no su nombre, por eso solo se muestran la transición y la fecha.
 */
function historyEntries(course) {
  const lastStatusIndex = course.statusHistory.length - 1;
  const statuses = course.statusHistory.map((entry, index) => ({
    at: entry.at,
    isCurrent: index === lastStatusIndex,
    title:
      entry.from === null
        ? t('courses.detail.history.created')
        : t('courses.detail.history.status', {
            status: t(`domain.courseStatus.${entry.to}`),
          }),
  }));
  const codes = course.codeHistory.map((entry) => ({
    at: entry.at,
    isCurrent: false,
    title:
      entry.from === null
        ? t('courses.detail.history.codeAssigned', { code: entry.to })
        : t('courses.detail.history.codeCorrected', {
            from: entry.from,
            to: entry.to,
          }),
  }));
  return [...statuses, ...codes].sort(
    (first, second) => new Date(first.at).getTime() - new Date(second.at).getTime(),
  );
}

function createHistoryItem({ at, isCurrent, title }) {
  const item = cloneTemplate('history-item');
  item.classList.add(isCurrent ? 'timeline__item--current' : 'timeline__item--done');
  item.querySelector('[data-done-icon]').toggleAttribute('hidden', isCurrent);
  setFieldTexts(item, 'entryTitle', title);
  const stateKey = isCurrent ? 'courses.detail.history.current' : 'courses.detail.history.done';
  setFieldTexts(item, 'entryState', ` (${t(stateKey)})`);
  setFieldTexts(item, 'entryMeta', formatDateTime(at));
  return item;
}

function renderHistory(course) {
  const entries = historyEntries(course);
  for (const list of root.querySelectorAll('[data-history]')) {
    list.replaceChildren(...entries.map(createHistoryItem));
  }
}

function renderSideStatus(course) {
  const codeStateKey = course.codeValidated
    ? 'courses.detail.side.codeValidated'
    : 'courses.detail.side.codeNotValidated';
  setFieldTexts(
    root,
    'codeState',
    course.code ? t(codeStateKey, { code: course.code }) : t('courses.codePending'),
  );
  for (const row of root.querySelectorAll('[data-row]')) {
    const value = course[row.dataset.row];
    row.hidden = !value;
    setFieldTexts(row, row.dataset.row, formatDateTime(value));
  }
}

/**
 * Dibuja todos los datos del curso (RF-040 CA1).
 * @param {object} course Curso de GET /courses/{id}.
 * @param {Record<string, Map<string, object>>} catalogs Catálogos de loadCatalogs().
 * @param {{ metaKey?: string }} [options] Clave de la línea bajo el título: recibe {school}, {author}, {updatedAt} y {submittedAt}.
 */
export function renderCourse(course, catalogs, { metaKey = 'courses.detail.updatedMeta' } = {}) {
  const values = fieldValues(course, catalogs);
  for (const [field, value] of Object.entries(values)) setFieldTexts(root, field, value);
  setFieldTexts(root, 'courseTitle', courseTitle(course));
  setFieldTexts(
    root,
    'courseMeta',
    t(metaKey, {
      school: values.school,
      author: values.createdBy,
      updatedAt: formatDateTime(course.updatedAt),
      submittedAt: formatDateTime(course.submittedAt),
    }),
  );
  renderStatusBadge(root, course.status);
  for (const tag of root.querySelectorAll('[data-code-pending]')) tag.hidden = Boolean(course.code);
  renderAttachments(course);
  renderHistory(course);
  renderSideStatus(course);
}

/**
 * Muestra solo las acciones disponibles; ocultarlas es experiencia de usuario, el servidor decide (AUTH-18).
 * @param {object} course
 * @param {Record<string, boolean>} available Por clave de data-link o data-operation.
 */
export function renderOperations(course, available) {
  const links = courseLinks(course.id);
  for (const link of root.querySelectorAll('[data-link="continue"], [data-link="review"]')) {
    link.href = links[link.dataset.link];
    link.hidden = !available[link.dataset.link];
  }
  for (const button of root.querySelectorAll('[data-operation]')) {
    button.hidden = !available[button.dataset.operation];
  }
  const hasOperations = Object.values(available).some(Boolean);
  for (const card of root.querySelectorAll('[data-actions-card]')) card.hidden = !hasOperations;
  // RF-008 CA3, RF-040 CA2: sin operaciones disponibles la vista se anuncia como solo lectura.
  for (const tag of root.querySelectorAll('[data-read-only]')) tag.hidden = hasOperations;
}

/** Enlace "volver": al listado que corresponde al rol. */
export function renderBackLink({ href, labelKey }) {
  const link = root.querySelector('[data-link="back"]');
  link.href = href;
  const label = link.querySelector('[data-field="backLabel"]');
  label.dataset.i18n = labelKey; // applyTranslations lo mantiene al cambiar de idioma
  label.textContent = t(labelKey);
}

function createPowerCampusField({ label, value, meta }) {
  const item = cloneTemplate('pc-field');
  setFieldTexts(item, 'pcLabel', label);
  setFieldTexts(item, 'pcValue', value);
  setFieldTexts(item, 'pcMeta', meta);
  const button = item.querySelector('[data-action="copy-value"]');
  button.dataset.copyValue = value;
  button.dataset.copyLabel = label;
  button.setAttribute('aria-label', t('courses.powerCampus.copy', { field: label }));
  return item;
}

/** PV-15 (propuesta UX D-10): datos para transcribir a Power Campus en cursos aprobados o en producción (RN-24). */
export function renderPowerCampus(course) {
  const card = root.querySelector('[data-power-campus]');
  const isVisible = POWER_CAMPUS_STATUSES.includes(course.status);
  card.hidden = !isVisible;
  if (!isVisible) return;
  const fields = [
    { label: t('courses.detail.fields.code'), value: course.code },
    {
      label: t('courses.detail.fields.powerCampusName'),
      value: course.powerCampusName,
    },
    { label: t('courses.detail.fields.credits'), value: course.credits },
    {
      label: t('courses.powerCampus.hours'),
      value: `${course.classHours} / ${course.extraClassHours}`,
      meta: t('courses.powerCampus.total', { hours: course.totalHours }),
    },
    {
      label: t('courses.detail.fields.modality'),
      value: domainLabel('modality', course.modality),
    },
    {
      label: t('courses.detail.fields.shortDescription'),
      value: course.shortDescription,
    },
  ].map((field) => ({ meta: '', ...field, value: String(field.value ?? '') }));
  card.querySelector('[data-pc-fields]').replaceChildren(...fields.map(createPowerCampusField));
}

/**
 * Muestra uno de los estados de la página (JS-14).
 * @param {'loading' | 'ready' | 'not-found' | 'error'} state
 */
export function showDetailState(state) {
  root.setAttribute('aria-busy', String(state === 'loading'));
  for (const panel of root.querySelectorAll('[data-state-panel]')) {
    panel.hidden = panel.dataset.statePanel !== state;
  }
}

/** Botones del contenido principal (reintentar, copiar, código): delegación (JS-11). */
export function onDetailAction(handler) {
  root.addEventListener('click', (event) => {
    const control = event.target.closest('button[data-action]');
    if (control) handler(control.dataset.action, control);
  });
}
