// F-02 · Clasificación académica con valores vigentes de los catálogos (RF-020, RF-025 CA1 y CA2, RN-25).
import { fillSelect } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { listCatalogItems, listFixedValues } from '../features/courses/course-form.api.js';
import { mountCourseStep } from '../features/courses/course-form.step.js';

const NONE_SYSTEM_KEY = 'none';
// Campo del curso → catálogo administrable que lo alimenta.
const CATALOG_SELECTS = Object.freeze({
  sfiaAreaId: 'sfia-areas',
  topicId: 'topics',
  learningMethodologyId: 'learning-methodologies',
  certifyingBodyId: 'certifying-bodies',
});

const form = document.querySelector('[data-form="course"]');
let options = null; // opciones cargadas, para volver a traducir las fijas al cambiar de idioma

const toOption = ({ id, name }) => ({ value: id, label: name });
const isNoneCertification = (certificationId) =>
  options.certificationId.find(({ id }) => id === certificationId)?.systemKey === NONE_SYSTEM_KEY;

/** RF-020 CA4 y CA5: los nombres de catálogo no se traducen; los valores fijos y "No tiene" sí (I18N-07). */
function renderOptions() {
  for (const field of Object.keys(CATALOG_SELECTS)) {
    fillSelect(form.elements[field], options[field].map(toOption));
  }
  fillSelect(
    form.elements.complexityLevel,
    options.complexityLevel.map(({ value }) => ({
      value,
      label: t(`domain.complexityLevel.${value}`),
    })),
  );
  fillSelect(
    form.elements.certificationId,
    options.certificationId.map(({ id, name, systemKey }) => ({
      value: id,
      label: systemKey === NONE_SYSTEM_KEY ? t('domain.certification.none') : name,
    })),
  );
}

/** RN-25: la casa certificadora solo se pide si la certificación elegida no es "No tiene". */
function syncCertifyingBody() {
  const certificationId = form.elements.certificationId.value;
  const isNeeded = certificationId !== '' && !isNoneCertification(certificationId);
  form.querySelector('[data-certifying-body-field]').hidden = !isNeeded;
}

async function loadOptions(certifications) {
  const fields = Object.keys(CATALOG_SELECTS);
  const [complexityLevel, ...catalogs] = await Promise.all([
    listFixedValues('complexity-levels'),
    ...fields.map((field) => listCatalogItems(CATALOG_SELECTS[field])),
  ]);
  options = {
    ...Object.fromEntries(fields.map((field, index) => [field, catalogs[index]])),
    complexityLevel,
    certificationId: certifications,
  };
}

form.elements.certificationId.addEventListener('change', syncCertifyingBody);
await mountCourseStep({
  stepKey: 'classification',
  async prepare({ certifications }) {
    await loadOptions(certifications);
    renderOptions();
  },
  render() {
    renderOptions();
    syncCertifyingBody();
  },
});
