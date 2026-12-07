import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateAge,
  validateBirthDate,
  validateInstitutionalEmail,
  validateLoginInput,
  validatePassword,
  validateUser,
} from '../../../../shared/validation/user-rules.js';

const TODAY = new Date('2026-11-30T12:00:00.000Z');
const ruleOf = (value) => validatePassword(value)?.params.rule;
const fieldsOf = (errors) => errors.map((error) => `${error.field}:${error.code}`);

const validUser = {
  firstName: 'Ana',
  lastName: 'Mora',
  nationalId: '123456789',
  email: 'amora@ucenfotec.ac.cr',
  phone: '88887777',
  birthDate: '1990-01-01',
  sex: 'female',
  role: 'rector',
  password: 'Abcdefg1',
};

describe('RNF-001..004 password policy', () => {
  it('rejects 7 and 16 characters', () => {
    assert.equal(ruleOf('Abcdef1'), 'length');
    assert.equal(ruleOf('Abcdefghijklmn12'), 'length');
  });

  it('accepts 8 and 15 characters with upper, lower and digit', () => {
    assert.equal(validatePassword('Abcdefg1'), null);
    assert.equal(validatePassword('Abcdefghijklm12'), null);
  });

  it('rejects a password without uppercase, lowercase or digit', () => {
    assert.equal(ruleOf('abcdefg1'), 'uppercase');
    assert.equal(ruleOf('ABCDEFG1'), 'lowercase');
    assert.equal(ruleOf('Abcdefgh'), 'digit');
  });

  it('rejects a non string value', () => {
    assert.equal(ruleOf({ $ne: null }), 'length');
  });
});

describe('RF-002 CA3 login form', () => {
  it('requires both fields', () => {
    assert.deepEqual(fieldsOf(validateLoginInput({ email: '', password: '' })), [
      'email:required',
      'password:required',
    ]);
  });

  it('rejects an email outside the institutional domain', () => {
    assert.equal(validateInstitutionalEmail('ana@gmail.com').code, 'invalid_email_domain');
    assert.equal(validateInstitutionalEmail('sin-arroba').code, 'invalid_format');
    assert.equal(validateInstitutionalEmail('Ana@UCENFOTEC.ac.cr'), null);
  });
});

describe('RF-003 user registration', () => {
  it('CA1 accepts a complete valid user', () => {
    assert.deepEqual(validateUser(validUser, { today: TODAY }), []);
  });

  it('CA1 national id accepts 9 and 12 digits and rejects 8, 13 and hyphens', () => {
    const codeFor = (nationalId) =>
      validateUser({ ...validUser, nationalId }, { today: TODAY })[0]?.code ?? null;
    assert.equal(codeFor('123456789'), null);
    assert.equal(codeFor('123456789012'), null);
    assert.equal(codeFor('12345678'), 'invalid_format');
    assert.equal(codeFor('1234567890123'), 'invalid_format');
    assert.equal(codeFor('1-2345-6789'), 'invalid_format');
  });

  it('CA1 phone accepts 8 digits and rejects 7 and 9', () => {
    const codeFor = (phone) =>
      validateUser({ ...validUser, phone }, { today: TODAY })[0]?.code ?? null;
    assert.equal(codeFor('88887777'), null);
    assert.equal(codeFor('8888777'), 'invalid_format');
    assert.equal(codeFor('888877771'), 'invalid_format');
  });

  it('CA4 computes the age and enforces 18 to 100', () => {
    assert.equal(calculateAge('2008-11-30', TODAY), 18);
    assert.equal(calculateAge('2008-12-01', TODAY), 17);
    assert.equal(validateBirthDate('2008-11-30', TODAY), null);
    assert.equal(validateBirthDate('2008-12-01', TODAY).code, 'age_out_of_range');
    assert.equal(validateBirthDate('1926-11-30', TODAY), null); // 100 años
    assert.equal(validateBirthDate('1925-11-30', TODAY).code, 'age_out_of_range'); // 101 años
    assert.equal(validateBirthDate('2026-02-30', TODAY).code, 'invalid_format');
  });

  it('CA5 reports the password rule that fails', () => {
    const [error] = validateUser({ ...validUser, password: 'abcdefg1' }, { today: TODAY });
    assert.deepEqual(
      [error.field, error.code, error.params.rule],
      ['password', 'password_policy', 'uppercase'],
    );
  });

  it('reports every missing required field', () => {
    assert.deepEqual(fieldsOf(validateUser({}, { today: TODAY })), [
      'firstName:required',
      'lastName:required',
      'nationalId:required',
      'email:required',
      'phone:required',
      'birthDate:required',
      'sex:required',
      'role:required',
      'password:required',
    ]);
  });
});

describe('RF-004 single role', () => {
  it('CA1 rejects a role outside the five fixed roles', () => {
    const [error] = validateUser({ ...validUser, role: 'superuser' }, { today: TODAY });
    assert.deepEqual([error.field, error.code], ['role', 'invalid_option']);
  });

  it('CA3 requires a school for a school director', () => {
    const errors = validateUser({ ...validUser, role: 'school_director' }, { today: TODAY });
    assert.deepEqual(fieldsOf(errors), ['schoolId:required']);
  });
});

describe('RF-005 CA3 user edition', () => {
  it('keeps the previous password when the field is empty', () => {
    assert.deepEqual(
      validateUser({ firstName: 'Ana María', password: '' }, { today: TODAY, partial: true }),
      [],
    );
  });

  it('validates the password when one is provided', () => {
    const errors = validateUser({ password: 'corta' }, { today: TODAY, partial: true });
    assert.deepEqual(fieldsOf(errors), ['password:password_policy']);
  });
});
