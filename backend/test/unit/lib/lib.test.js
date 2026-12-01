import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../../../src/lib/errors.js';
import { assertUploadedFile, hasValidSignature } from '../../../src/lib/file-signature.js';
import { parseListQuery, parseObjectId, pickAllowed } from '../../../src/lib/http-input.js';
import { hashPassword, verifyPassword } from '../../../src/lib/passwords.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const PHOTO_RULES = { allowedTypes: { '.png': 'image/png' }, maxBytes: 10 };
const fileOf = (name, buffer) => ({
  originalname: name,
  mimetype: 'image/png',
  size: buffer.length,
  buffer,
});

function codeOf(action) {
  try {
    action();
    return null;
  } catch (error) {
    assert.ok(error instanceof AppError);
    return `${error.status}:${error.code}`;
  }
}

describe('SEC-13 uploaded files', () => {
  it('accepts a file whose signature matches its extension', () => {
    assert.equal(hasValidSignature(PNG, '.PNG'), true);
    assert.deepEqual(assertUploadedFile(fileOf('foto.png', PNG), PHOTO_RULES), {
      extension: '.png',
      contentType: 'image/png',
    });
  });

  it('rejects a renamed file, an extension outside the list and a missing file', () => {
    assert.equal(
      codeOf(() =>
        assertUploadedFile(fileOf('virus.png', Buffer.from('MZ ejecutable')), PHOTO_RULES),
      ),
      '415:file_type_not_allowed',
    );
    assert.equal(
      codeOf(() => assertUploadedFile(fileOf('foto.gif', PNG), PHOTO_RULES)),
      '415:file_type_not_allowed',
    );
    assert.equal(
      codeOf(() => assertUploadedFile(undefined, PHOTO_RULES)),
      '422:validation_failed',
    );
  });

  it('rejects a declared Content-Type that does not match the extension', () => {
    const declaredAsPdf = { ...fileOf('foto.png', PNG), mimetype: 'application/pdf' };
    assert.equal(
      codeOf(() => assertUploadedFile(declaredAsPdf, PHOTO_RULES)),
      '415:file_type_not_allowed',
    );
  });

  it('rejects one byte over the limit', () => {
    const big = Buffer.concat([PNG, Buffer.alloc(1)]);
    assert.equal(
      codeOf(() => assertUploadedFile(fileOf('foto.png', big), PHOTO_RULES)),
      '413:file_too_large',
    );
  });
});

describe('API-13..15 http input', () => {
  it('answers 404 for a malformed identifier', () => {
    assert.equal(
      codeOf(() => parseObjectId('abcdefghijkl')),
      '404:not_found',
    );
    assert.equal(parseObjectId('6740f1c2a9e3b54d2c1f0a11').toString(), '6740f1c2a9e3b54d2c1f0a11');
  });

  it('applies pagination defaults and limits', () => {
    const options = { sortable: ['name'], defaultSort: 'name' };
    assert.deepEqual(parseListQuery({}, options), {
      page: 1,
      pageSize: 10,
      sort: { name: 1, _id: 1 },
      q: '',
    });
    // _id desempata los valores repetidos para que la paginación no repita ni omita filas.
    assert.deepEqual(parseListQuery({ sort: '-name', pageSize: '100' }, options).sort, {
      name: -1,
      _id: 1,
    });
    assert.equal(
      codeOf(() => parseListQuery({ pageSize: '101' }, options)),
      '400:invalid_parameter',
    );
    assert.equal(
      codeOf(() => parseListQuery({ sort: 'passwordHash' }, options)),
      '400:invalid_parameter',
    );
    assert.equal(
      codeOf(() => parseListQuery({ page: '0' }, options)),
      '400:invalid_parameter',
    );
  });

  it('rejects unknown and read only fields and never returns the client object', () => {
    const body = { name: 'Ana' };
    const picked = pickAllowed(body, ['name', 'phone']);
    assert.deepEqual(picked, { name: 'Ana' });
    assert.notEqual(picked, body);
    try {
      pickAllowed({ name: 'Ana', role2: 'x', status: 'approved' }, ['name'], ['status']);
      assert.fail('debió lanzar');
    } catch (error) {
      assert.deepEqual(error.errors, [
        { field: 'role2', code: 'unknown_field' },
        { field: 'status', code: 'read_only_field' },
      ]);
    }
  });
});

describe('RNF-005, RNF-006 password hashing', () => {
  it('stores a salted PBKDF2 hash and verifies only the right password', async () => {
    const hash = await hashPassword('Segura123');
    assert.match(hash, /^pbkdf2_sha256\$600000\$/);
    assert.ok(!hash.includes('Segura123'));
    assert.notEqual(hash, await hashPassword('Segura123'));
    assert.equal(await verifyPassword('Segura123', hash), true);
    assert.equal(await verifyPassword('segura123', hash), false);
    assert.equal(await verifyPassword('Segura123', 'no-es-un-hash'), false);
  });
});
