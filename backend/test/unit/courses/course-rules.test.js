import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateTotalHours,
  validateCourseDraft,
  validateCourseForSubmission,
} from '../../../../shared/validation/course-rules.js';

const ID = '6740f0aaa9e3b54d2c1f0a01';
const draft = (fields) =>
  validateCourseDraft({ code: 'SOFT-101', name: 'Programación web', ...fields });
const codesOf = (errors) => errors.map(({ field, code }) => `${field}:${code}`).sort();
const errorOf = (errors, field) => errors.find((error) => error.field === field);

function completeCourse(overrides = {}) {
  return {
    code: 'SOFT-101',
    codeRequested: false,
    name: 'Programación web',
    sfiaAreaId: null,
    topicId: ID,
    learningMethodologyId: ID,
    certificationId: ID,
    certifyingBodyId: ID,
    complexityLevel: 'basic',
    modality: 'in_person',
    currency: null,
    powerCampusName: 'PROGRAMACION WEB',
    credits: 4,
    classHours: 0,
    extraClassHours: 300,
    requiredPrerequisites: 'Ninguno',
    desiredPrerequisites: 'Ninguno',
    belongsToProgram: false,
    programName: null,
    shortDescription: 'Corta',
    metaDescription: 'Meta',
    longDescription: 'Larga',
    competency: 'Competencia',
    specificCapabilities: 'Capacidades',
    entryProfile: 'Ingreso',
    exitProfile: 'Salida',
    keywords: ['web'],
    ecommerce: { isOpen: false, startDate: null, endDate: null },
    metadata: 'Metadata',
    ...overrides,
  };
}

describe('RF-018 course draft identity', () => {
  it('CA1 accepts code and name and requires both (RN-07)', () => {
    assert.deepEqual(draft({}), []);
    assert.deepEqual(codesOf(validateCourseDraft({})), ['code:required', 'name:required']);
  });

  it('CA2 makes the code optional when it is requested from curriculum development', () => {
    assert.deepEqual(validateCourseDraft({ codeRequested: true, name: 'Redes' }), []);
    assert.deepEqual(codesOf(validateCourseDraft({ codeRequested: false, name: 'Redes' })), [
      'code:required',
    ]);
  });

  it('CA3 accepts only the PREFIX-NUMBER format', () => {
    for (const code of ['SOFT-101', 'TI-10', 'CIBER-9999']) assert.deepEqual(draft({ code }), []);
    for (const code of [
      'SOFT 101',
      'soft-101',
      'S-101',
      'SOFTWA-101',
      'SOFT-1',
      'SOFT-10000',
      101,
    ]) {
      assert.deepEqual(errorOf(draft({ code }), 'code'), {
        field: 'code',
        code: 'invalid_format',
        params: { format: 'course_code' },
      });
    }
  });

  it('requires a name of at least 3 characters (Appendix B)', () => {
    assert.deepEqual(errorOf(draft({ name: 'ab' }), 'name').code, 'min_length');
    assert.deepEqual(errorOf(draft({ name: ' ab ' }), 'name').code, 'min_length');
    assert.deepEqual(draft({ name: 'abc' }), []);
    assert.equal(errorOf(draft({ name: 'a'.repeat(151) }), 'name').code, 'max_length');
    assert.equal(errorOf(draft({ name: { $ne: null } }), 'name').code, 'invalid_format');
  });

  it('partial mode only checks the fields that are present', () => {
    assert.deepEqual(validateCourseDraft({ credits: 3 }, { partial: true }), []);
    assert.deepEqual(codesOf(validateCourseDraft({ name: '' }, { partial: true })), [
      'name:required',
    ]);
  });
});

describe('RF-021 academic load and modality', () => {
  it('CA1 and CA5 accept only integer credits from 1 to 12', () => {
    for (const credits of [1, 12]) assert.deepEqual(draft({ credits }), []);
    for (const credits of [0, 13]) {
      assert.deepEqual(errorOf(draft({ credits }), 'credits'), {
        field: 'credits',
        code: 'out_of_range',
        params: { min: 1, max: 12 },
      });
    }
    for (const credits of [2.5, 'abc']) {
      assert.equal(errorOf(draft({ credits }), 'credits').code, 'not_integer');
    }
  });

  it('CA2 accepts only hours from 0 to 300', () => {
    for (const field of ['classHours', 'extraClassHours']) {
      for (const hours of [0, 300]) assert.deepEqual(draft({ [field]: hours }), []);
      for (const hours of [-1, 301]) {
        assert.deepEqual(errorOf(draft({ [field]: hours }), field).params, { min: 0, max: 300 });
      }
    }
  });

  it('CA3 and RN-16 calculate total hours as class plus extra class hours', () => {
    assert.equal(calculateTotalHours(30, 15), 45);
    assert.equal(calculateTotalHours(0, 0), 0);
    assert.equal(calculateTotalHours(30, null), null);
    assert.equal(calculateTotalHours(undefined, 15), null);
  });

  it('CA4 restricts modality, complexity level and currency to their fixed lists', () => {
    assert.deepEqual(
      draft({ modality: 'hybrid', complexityLevel: 'variable', currency: 'USD' }),
      [],
    );
    assert.deepEqual(
      codesOf(draft({ modality: 'remote', complexityLevel: 'expert', currency: 'EUR' })),
      ['complexityLevel:invalid_option', 'currency:invalid_option', 'modality:invalid_option'],
    );
  });
});

describe('RF-022 texts with a limit', () => {
  const limits = { powerCampusName: 40, shortDescription: 250, metaDescription: 155 };

  for (const [field, max] of Object.entries(limits)) {
    it(`RN-17 to RN-19 accept ${max} characters in ${field} and reject ${max + 1} without trimming`, () => {
      assert.deepEqual(draft({ [field]: 'a'.repeat(max) }), []);
      assert.deepEqual(draft({ [field]: 'ñ'.repeat(max) }), []);
      assert.deepEqual(errorOf(draft({ [field]: 'a'.repeat(max + 1) }), field), {
        field,
        code: 'max_length',
        params: { max, actual: max + 1 },
      });
    });
  }

  it('rejects values that are not text', () => {
    assert.equal(errorOf(draft({ competency: 5 }), 'competency').code, 'invalid_format');
    assert.equal(
      errorOf(draft({ shortDescription: ['a'] }), 'shortDescription').code,
      'invalid_format',
    );
  });
});

describe('RF-020, RF-023, RF-026 classification, keywords and e-commerce', () => {
  it('RF-020 rejects malformed catalog references', () => {
    assert.deepEqual(draft({ topicId: ID, sfiaAreaId: null }), []);
    for (const topicId of ['abc', 42, { $ne: null }]) {
      assert.equal(errorOf(draft({ topicId }), 'topicId').code, 'invalid_reference');
    }
  });

  it('RF-023 CA3 rejects duplicated keywords ignoring case and accents', () => {
    assert.deepEqual(draft({ keywords: ['html', 'css'] }), []);
    assert.deepEqual(draft({ keywords: [] }), []);
    assert.equal(
      errorOf(draft({ keywords: ['Diseño', 'diseno'] }), 'keywords').code,
      'duplicate_value',
    );
    assert.equal(errorOf(draft({ keywords: ['html', ' '] }), 'keywords').code, 'invalid_format');
    assert.equal(errorOf(draft({ keywords: 'html, css' }), 'keywords').code, 'invalid_format');
    assert.equal(errorOf(draft({ keywords: '' }), 'keywords').code, 'invalid_format');
    assert.deepEqual(draft({ keywords: null }), []);
  });

  it('RF-026 CA1 accepts an end date equal to the start date and rejects an earlier one', () => {
    const ecommerce = (endDate) => ({ isOpen: true, startDate: '2027-01-10', endDate });
    assert.deepEqual(draft({ ecommerce: ecommerce('2027-01-10') }), []);
    assert.deepEqual(draft({ ecommerce: ecommerce('2027-01-09') }), [
      { field: 'ecommerce.endDate', code: 'date_range_invalid', params: {} },
    ]);
  });

  it('RF-026 validates the e-commerce structure', () => {
    assert.deepEqual(draft({ ecommerce: { isOpen: false } }), []);
    assert.deepEqual(
      codesOf(draft({ ecommerce: { isOpen: 'yes', startDate: '2027-02-30', extra: 1 } })),
      [
        'ecommerce.extra:unknown_field',
        'ecommerce.isOpen:invalid_format',
        'ecommerce.startDate:invalid_format',
      ],
    );
    assert.equal(errorOf(draft({ ecommerce: 'open' }), 'ecommerce').code, 'invalid_format');
  });
});

describe('RF-030 submission completeness', () => {
  it('CA1 accepts a complete course', () => {
    assert.deepEqual(validateCourseForSubmission(completeCourse()), []);
  });

  it('CA2 reports every missing required field at once', () => {
    const errors = validateCourseForSubmission({
      codeRequested: true,
      name: 'Redes',
      keywords: [],
    });
    assert.ok(errors.every((error) => error.code === 'required'));
    assert.deepEqual(
      errors.map((error) => error.field).sort(),
      [
        'belongsToProgram',
        'certificationId',
        'classHours',
        'competency',
        'complexityLevel',
        'credits',
        'desiredPrerequisites',
        'ecommerce.isOpen',
        'entryProfile',
        'exitProfile',
        'extraClassHours',
        'keywords',
        'learningMethodologyId',
        'longDescription',
        'metaDescription',
        'metadata',
        'modality',
        'powerCampusName',
        'requiredPrerequisites',
        'shortDescription',
        'specificCapabilities',
        'topicId',
      ].sort(),
    );
  });

  it('RF-020 CA2 and PV-25 do not require SFIA area nor currency', () => {
    const errors = validateCourseForSubmission(
      completeCourse({ sfiaAreaId: null, currency: null }),
    );
    assert.deepEqual(errors, []);
  });

  it('RN-07 requires the code unless it was requested', () => {
    const withoutCode = completeCourse({ code: undefined });
    assert.deepEqual(codesOf(validateCourseForSubmission(withoutCode)), ['code:required']);
    assert.deepEqual(validateCourseForSubmission({ ...withoutCode, codeRequested: true }), []);
  });

  it('RF-025 CA3 requires the program name only when the course belongs to a program', () => {
    const errors = validateCourseForSubmission(completeCourse({ belongsToProgram: true }));
    assert.deepEqual(codesOf(errors), ['programName:required']);
    assert.deepEqual(
      validateCourseForSubmission(
        completeCourse({ belongsToProgram: true, programName: 'Técnico web' }),
      ),
      [],
    );
  });

  it('RN-25 requires the certifying body unless the certification is "No tiene"', () => {
    const course = completeCourse({ certifyingBodyId: null });
    assert.deepEqual(codesOf(validateCourseForSubmission(course)), ['certifyingBodyId:required']);
    assert.deepEqual(validateCourseForSubmission(course, { certificationIsNone: true }), []);
  });

  it('RF-026 CA1 and CA3 require the e-commerce option and its dates when open', () => {
    assert.deepEqual(codesOf(validateCourseForSubmission(completeCourse({ ecommerce: null }))), [
      'ecommerce.isOpen:required',
    ]);
    const open = completeCourse({ ecommerce: { isOpen: true, startDate: null, endDate: null } });
    assert.deepEqual(codesOf(validateCourseForSubmission(open)), [
      'ecommerce.endDate:required',
      'ecommerce.startDate:required',
    ]);
  });

  it('CA1 also applies formats and limits, with one error per field', () => {
    const errors = validateCourseForSubmission(
      completeCourse({ powerCampusName: 'a'.repeat(41), credits: 13, name: 'ab' }),
    );
    assert.deepEqual(codesOf(errors), [
      'credits:out_of_range',
      'name:min_length',
      'powerCampusName:max_length',
    ]);
  });
});
