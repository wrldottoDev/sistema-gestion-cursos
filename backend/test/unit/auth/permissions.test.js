import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ROLES } from '../../../../shared/domain/constants.js';
import { homePathFor } from '../../../src/modules/auth/home-path.js';
import { createLoginAttempts } from '../../../src/modules/auth/login-attempts.js';
import { can, PERMISSIONS, permissionsFor } from '../../../src/modules/auth/permissions.js';
import { courseScopeFilter } from '../../../src/modules/auth/scope.js';

const { ADMIN, CURRICULUM_DEVELOPMENT, SCHOOL_DIRECTOR, RECTOR, VICE_RECTOR } = ROLES;

// Copia de la matriz de 13 §7.1: si permissions.js cambia sin actualizar el estándar, esta prueba falla.
const EXPECTED_MATRIX = {
  'users:manage': [ADMIN],
  'catalogs:manage': [ADMIN],
  'courses:read': [ADMIN, CURRICULUM_DEVELOPMENT, SCHOOL_DIRECTOR, RECTOR, VICE_RECTOR],
  'courses:create': [SCHOOL_DIRECTOR],
  'courses:update-draft': [SCHOOL_DIRECTOR],
  'courses:submit': [SCHOOL_DIRECTOR],
  'ai:suggest': [SCHOOL_DIRECTOR],
  'courses:review': [CURRICULUM_DEVELOPMENT],
  'courses:approve': [CURRICULUM_DEVELOPMENT],
  'courses:move-to-production': [CURRICULUM_DEVELOPMENT],
  'courses:deactivate': [ADMIN, CURRICULUM_DEVELOPMENT],
  'reports:production:read': [ADMIN, SCHOOL_DIRECTOR, RECTOR, VICE_RECTOR],
  'reports:history:read': [ADMIN, RECTOR, VICE_RECTOR],
};

describe('RNF-007 permission matrix', () => {
  it('declares exactly the permissions of the standard', () => {
    assert.deepEqual(Object.keys(PERMISSIONS).sort(), Object.keys(EXPECTED_MATRIX).sort());
  });

  for (const [permission, allowedRoles] of Object.entries(EXPECTED_MATRIX)) {
    for (const role of Object.values(ROLES)) {
      const expected = allowedRoles.includes(role);
      it(`${role} ${expected ? 'can' : 'cannot'} ${permission}`, () => {
        assert.equal(can(role, permission), expected);
      });
    }
  }

  it('denies unknown permissions and roles by default', () => {
    assert.equal(can(ADMIN, 'courses:delete'), false);
    assert.equal(can('guest', 'courses:read'), false);
    assert.deepEqual(permissionsFor('guest'), []);
  });
});

describe('RF-009 school scope', () => {
  it('limits a school director to their school and leaves other roles global', () => {
    assert.deepEqual(courseScopeFilter({ role: SCHOOL_DIRECTOR, schoolId: 'school-a' }), {
      schoolId: 'school-a',
    });
    assert.deepEqual(courseScopeFilter({ role: RECTOR, schoolId: null }), {});
  });
});

describe('RF-002 CA1 home view by role', () => {
  it('sends the administrator to users and the other roles to courses', () => {
    assert.equal(homePathFor(ADMIN), '/pages/users.html');
    assert.equal(homePathFor(SCHOOL_DIRECTOR), '/pages/my-courses.html');
    assert.equal(homePathFor(RECTOR), '/pages/courses.html');
  });
});

describe('SEC-23 login attempts', () => {
  it('blocks after five failures and unblocks when the window ends', () => {
    let now = new Date('2026-11-30T10:00:00Z');
    const attempts = createLoginAttempts({ clock: () => now });
    for (let index = 0; index < 4; index += 1) attempts.registerFailure('key');
    assert.equal(attempts.isBlocked('key'), false);
    attempts.registerFailure('key');
    assert.equal(attempts.isBlocked('key'), true);
    now = new Date('2026-11-30T10:15:00Z');
    assert.equal(attempts.isBlocked('key'), false);
  });

  it('resets the counter after a successful login', () => {
    const attempts = createLoginAttempts();
    for (let index = 0; index < 5; index += 1) attempts.registerFailure('key');
    attempts.reset('key');
    assert.equal(attempts.isBlocked('key'), false);
  });
});
