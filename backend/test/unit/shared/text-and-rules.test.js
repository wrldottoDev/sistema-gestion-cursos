import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { escapeRegex, normalizeText } from '../../../../shared/text/normalize-text.js';
import {
  integerInRange,
  maxLength,
  minLength,
  required,
} from '../../../../shared/validation/rules.js';

describe('RF-007 CA1 search without case or accents', () => {
  it('normalizes accents, case and spaces', () => {
    assert.equal(normalizeText('  DISEÑO   Ágil '), 'diseno agil');
    assert.equal(normalizeText('diseño ágil'), normalizeText('DISENO AGIL'));
    assert.equal(normalizeText(null), '');
  });

  it('escapes regular expression metacharacters', () => {
    assert.equal(escapeRegex('c++ (avanzado)'), 'c\\+\\+ \\(avanzado\\)');
  });
});

describe('shared validation rules', () => {
  it('required treats blank strings and empty arrays as missing', () => {
    assert.equal(required('  ').code, 'required');
    assert.equal(required([]).code, 'required');
    assert.equal(required(0), null);
  });

  it('maxLength counts unicode characters and reports the excess', () => {
    assert.equal(maxLength('x'.repeat(40), 40), null);
    assert.deepEqual(maxLength('x'.repeat(41), 40), {
      code: 'max_length',
      params: { max: 40, actual: 41 },
    });
    assert.equal(maxLength('😀'.repeat(40), 40), null);
  });

  it('minLength accepts the exact limit', () => {
    assert.equal(minLength('ab', 3).code, 'min_length');
    assert.equal(minLength('abc', 3), null);
  });

  it('integerInRange checks limits, decimals and text', () => {
    assert.equal(integerInRange(1, 1, 12), null);
    assert.equal(integerInRange('12', 1, 12), null);
    assert.equal(integerInRange(0, 1, 12).code, 'out_of_range');
    assert.equal(integerInRange(13, 1, 12).code, 'out_of_range');
    assert.equal(integerInRange(2.5, 1, 12).code, 'not_integer');
    assert.equal(integerInRange('abc', 1, 12).code, 'not_integer');
    assert.equal(integerInRange('', 1, 12).code, 'not_integer');
  });
});
