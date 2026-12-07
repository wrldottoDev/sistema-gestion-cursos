import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { createCatalogsRepository } from '../../../src/modules/catalogs/catalogs.repository.js';
import { createCatalogsService } from '../../../src/modules/catalogs/catalogs.service.js';
import { createCatalogItem, createSchool } from '../../support/catalog-fixtures.js';
import { startTestServer } from '../../support/server.js';

describe('ARC-06 catalogs service functions used by users and courses', () => {
  let server;
  let service;
  let school;
  let topic;

  before(async () => {
    server = await startTestServer();
    service = createCatalogsService({
      catalogsRepository: createCatalogsRepository(server.db),
      countCoursesUsing: async () => 0,
      countUsersBySchool: async () => 0,
      processCsv: async () => ({ rows: [], errors: [] }),
    });
    school = await createSchool(server.db, { code: 'SOFT', name: 'Escuela de Software' });
    topic = await createCatalogItem(server.db, 'topics', {
      code: '1',
      name: 'Redes',
      description: null,
    });
  });
  after(() => server.close());

  it('schoolExists and findSchoolById resolve a school by ObjectId', async () => {
    assert.equal(await service.schoolExists(school._id), true);
    assert.equal(await service.schoolExists(new ObjectId()), false);
    assert.deepEqual(await service.findSchoolById(school._id), {
      _id: school._id,
      code: 'SOFT',
      name: 'Escuela de Software',
    });
    assert.equal(await service.findSchoolById(new ObjectId()), null);
  });

  it('itemExists and findItemById use the API catalog key', async () => {
    assert.equal(await service.itemExists('topics', topic._id), true);
    assert.equal(await service.itemExists('topics', new ObjectId()), false);
    assert.equal(await service.itemExists('sfia-areas', topic._id), false);

    const found = await service.findItemById('topics', topic._id);
    assert.deepEqual(
      { _id: found._id, code: found.code, name: found.name, description: found.description },
      { _id: topic._id, code: '1', name: 'Redes', description: null },
    );
    assert.equal(found.nameNormalized, undefined);
    assert.equal(await service.findItemById('topics', new ObjectId()), null);
  });

  it('isNoneCertification is true only for the system item "No tiene" (RN-25)', async () => {
    const none = await server.db.collection('certifications').findOne({ systemKey: 'none' });
    const other = await createCatalogItem(server.db, 'certifications', { description: null });
    assert.equal(await service.isNoneCertification(none._id), true);
    assert.equal(await service.isNoneCertification(other._id), false);
    assert.equal(await service.isNoneCertification(new ObjectId()), false);
  });

  it('findNamesByIds returns a map from id string to name and skips missing items', async () => {
    const other = await createCatalogItem(server.db, 'topics', {
      code: '2',
      name: 'Datos',
      description: null,
    });
    const names = await service.findNamesByIds('topics', [topic._id, other._id, new ObjectId()]);
    assert.ok(names instanceof Map);
    assert.deepEqual(
      [...names.entries()].sort(),
      [
        [topic.id, 'Redes'],
        [other.id, 'Datos'],
      ].sort(),
    );
    assert.equal((await service.findNamesByIds('topics', [])).size, 0);
  });
});
