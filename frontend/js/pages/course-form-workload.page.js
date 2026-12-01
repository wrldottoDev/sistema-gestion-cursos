// F-03 · Carga académica: créditos, horas con total calculado, modalidad y moneda (RF-021, RN-14, RN-16).
import { cloneTemplate, fillSelect } from '../core/dom.js';
import { formatNumber, t } from '../core/i18n.js';
import { listFixedValues } from '../features/courses/course-form.api.js';
import { mountCourseStep } from '../features/courses/course-form.step.js';
import { calculateTotalHours } from '/shared/validation/course-rules.js';

const form = document.querySelector('[data-form="course"]');
let currencies = [];

/** Entero digitado o null; un valor vacío no cuenta como 0 (JS-28). */
const numberOf = (control) => (control.value === '' ? null : Number(control.value));

/** RF-021 CA3: el total se recalcula con cada cambio y no se puede editar. */
function renderTotalHours() {
  const { classHours, extraClassHours, totalHours } = form.elements;
  const total = calculateTotalHours(numberOf(classHours), numberOf(extraClassHours));
  totalHours.value = total === null ? '' : formatNumber(total);
}

/** RN-14: una opción por valor del catálogo fijo; la etiqueta se traduce por su valor (I18N-07). */
function renderModalities(modalities) {
  const items = modalities.map(({ value }) => {
    const item = cloneTemplate('modality-option');
    const input = item.querySelector('input');
    const label = item.querySelector('label');
    input.id = `modality-${value}`;
    input.value = value;
    label.htmlFor = input.id;
    label.dataset.i18n = `domain.modality.${value}`;
    label.textContent = t(label.dataset.i18n);
    return item;
  });
  form.querySelector('[data-modality-options]').replaceChildren(...items);
}

function renderCurrencies() {
  fillSelect(
    form.elements.currency,
    currencies.map(({ value }) => ({ value, label: t(`domain.currency.${value}`) })),
  );
}

form.addEventListener('input', renderTotalHours);
await mountCourseStep({
  stepKey: 'workload',
  async prepare() {
    const [modalities, currencyValues] = await Promise.all([
      listFixedValues('modalities'),
      listFixedValues('currencies'),
    ]);
    currencies = currencyValues;
    renderModalities(modalities);
    renderCurrencies();
  },
  render() {
    renderCurrencies();
    renderTotalHours();
  },
});
