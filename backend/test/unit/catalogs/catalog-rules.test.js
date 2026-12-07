import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CATALOG_FIELD_RULES,
  normalizeCatalogItem,
  validateCatalogItem,
} from '../../../../shared/validation/catalog-rules.js';

const codes = (errors) => errors.map((error) => `${error.field}:${error.code}`);

describe('RF-010 to RF-013 catalog item rules', () => {
  it('covers the seven manageable catalogs of the API', () => {
    assert.deepEqual(Object.keys(CATALOG_FIELD_RULES), [
      'schools',
      'degree-programs',
      'sfia-areas',
      'topics',
      'learning-methodologies',
      'certifying-bodies',
      'certifications',
    ]);
  });

  it('RF-010 CA4 requires the name in every catalog', () => {
    for (const catalogKey of Object.keys(CATALOG_FIELD_RULES)) {
      const errors = validateCatalogItem(catalogKey, { name: '   ' });
      assert.ok(codes(errors).includes('name:required'), catalogKey);
    }
  });

  it('RF-011 CA1 requires a school code of 2 to 5 uppercase letters', () => {
    const valid = ['TI', 'SOFT', 'CIBER'];
    const invalid = ['S', 'ESCUEL', 'soft', 'SO1', 'SO-F'];
    for (const code of valid) {
      assert.deepEqual(validateCatalogItem('schools', { code, name: 'Escuela' }), [], code);
    }
    for (const code of invalid) {
      const [error] = validateCatalogItem('schools', { code, name: 'Escuela' });
      assert.deepEqual(error, {
        field: 'code',
        code: 'invalid_format',
        params: { format: 'school_code' },
      });
    }
  });

  it('RN-21 description is optional for SFIA areas, topics and certifications', () => {
    for (const catalogKey of ['sfia-areas', 'topics', 'certifications']) {
      assert.deepEqual(validateCatalogItem(catalogKey, { name: 'Redes' }), []);
      assert.deepEqual(validateCatalogItem(catalogKey, { name: 'Redes', description: null }), []);
    }
  });

  it('RF-012 CA2 description, code and name are required for learning methodologies', () => {
    assert.deepEqual(codes(validateCatalogItem('learning-methodologies', {})), [
      'code:required',
      'name:required',
      'description:required',
    ]);
  });

  it('RF-011 CA3 a degree program requires code, name and school', () => {
    assert.deepEqual(codes(validateCatalogItem('degree-programs', {})), [
      'code:required',
      'name:required',
      'schoolId:required',
    ]);
  });

  it('accepts values at the length limits and rejects one more character', () => {
    const atLimit = { code: 'c'.repeat(20), name: 'n'.repeat(120), description: 'd'.repeat(500) };
    assert.deepEqual(validateCatalogItem('learning-methodologies', atLimit), []);
    const over = { code: 'c'.repeat(21), name: 'n'.repeat(121), description: 'd'.repeat(501) };
    const errors = validateCatalogItem('learning-methodologies', over);
    assert.deepEqual(codes(errors), [
      'code:max_length',
      'name:max_length',
      'description:max_length',
    ]);
    assert.deepEqual(errors[1].params, { max: 120, actual: 121 });
  });

  it('partial mode only checks the fields that are present', () => {
    assert.deepEqual(validateCatalogItem('schools', {}, { partial: true }), []);
    assert.deepEqual(codes(validateCatalogItem('schools', { name: '' }, { partial: true })), [
      'name:required',
    ]);
  });

  it('normalizeCatalogItem trims, uppercases the code, nulls a blank description and ignores other fields', () => {
    const input = { code: ' abp ', name: '  Aula invertida ', description: '  ', extra: 'x' };
    assert.deepEqual(normalizeCatalogItem('learning-methodologies', input), {
      code: 'ABP',
      name: 'Aula invertida',
      description: null,
    });
    assert.deepEqual(normalizeCatalogItem('topics', { name: null }), { name: '' });
    assert.deepEqual(normalizeCatalogItem('topics', {}), {});
    assert.equal(input.code, ' abp ');
  });
});
