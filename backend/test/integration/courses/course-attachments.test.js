import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ObjectId } from 'mongodb';
import { ATTACHMENT_MAX_BYTES } from '../../../../shared/domain/constants.js';
import { createSchoolWithDirector, insertCourse } from '../../support/course-fixtures.js';
import { createUsersOfEveryRole } from '../../support/fixtures.js';
import { api, loginAs, startTestServer } from '../../support/server.js';

const PDF = Buffer.from('%PDF-1.7\ncontenido ficticio de prueba\n%%EOF');
const DOCX = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
const DOC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2]);
const EXE = Buffer.from('MZ\u0090\u0000ejecutable ficticio');
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function fileForm(buffer, name, type = 'application/pdf', field = 'file') {
  const form = new FormData();
  form.append(field, new Blob([buffer], { type }), name);
  return form;
}

/** PDF válido del tamaño exacto indicado. */
function pdfOfSize(bytes) {
  const buffer = Buffer.alloc(bytes, 0x20);
  PDF.copy(buffer);
  return buffer;
}

describe('RF-027 Word and PDF attachments', () => {
  let server;
  let users;
  let director;
  let cookies;
  let course;

  before(async () => {
    server = await startTestServer();
    users = await createUsersOfEveryRole(server.db);
    ({ director } = await createSchoolWithDirector(server.db));
    cookies = {
      director: await loginAs(server, director),
      curriculum: await loginAs(server, users.curriculum),
      rector: await loginAs(server, users.rector),
    };
    course = await insertCourse(server.db, { director });
  });
  after(() => server.close());

  const upload = (form, target = course, cookie = cookies.director) =>
    api(server, 'POST', `/courses/${target.id}/attachments`, { cookie, form });
  const countFiles = () => server.db.collection('files.files').countDocuments();

  it('CA1 stores a PDF and lists it with name, size and date', async () => {
    const { status, body, headers } = await upload(fileForm(PDF, 'programa del curso.pdf'));
    assert.equal(status, 201);
    assert.deepEqual(Object.keys(body.data).sort(), [
      'contentType',
      'fileName',
      'id',
      'size',
      'uploadedAt',
    ]);
    assert.equal(body.data.fileName, 'programa del curso.pdf');
    assert.equal(body.data.contentType, 'application/pdf');
    assert.equal(body.data.size, PDF.length);
    assert.equal(
      headers.get('location'),
      `/api/v1/courses/${course.id}/attachments/${body.data.id}`,
    );

    const list = await api(server, 'GET', `/courses/${course.id}/attachments`, {
      cookie: cookies.director,
    });
    assert.deepEqual(list.body.data, [body.data]);
    const detail = await api(server, 'GET', `/courses/${course.id}`, { cookie: cookies.director });
    assert.deepEqual(detail.body.data.attachments, [body.data]);

    // SEC-13: en GridFS el nombre es aleatorio; el original queda solo como metadato.
    const stored = await server.db
      .collection('files.files')
      .findOne({ _id: new ObjectId(body.data.id) });
    assert.notEqual(stored.filename, 'programa del curso.pdf');
    assert.equal(stored.metadata.fileName, 'programa del curso.pdf');
  });

  it('CA1 accepts .docx and .doc with the canonical content type', async () => {
    const docx = await upload(fileForm(DOCX, 'Sílabo.DOCX', 'application/octet-stream'));
    assert.equal(docx.status, 201);
    assert.equal(docx.body.data.contentType, DOCX_TYPE);
    assert.equal(docx.body.data.fileName, 'Sílabo.DOCX');
    const doc = await upload(fileForm(DOC, 'antiguo.doc', 'application/msword'));
    assert.equal(doc.status, 201);
    assert.equal(doc.body.data.contentType, 'application/msword');
  });

  it('CA2 rejects an .exe renamed to .pdf and any other type with 415', async () => {
    const filesBefore = await countFiles();
    const rejected = [
      fileForm(EXE, 'programa.pdf'),
      fileForm(EXE, 'instalador.exe', 'application/x-msdownload'),
      fileForm(PDF, 'programa.txt', 'text/plain'),
      fileForm(PDF, 'programa.docx', DOCX_TYPE), // firma de PDF con extensión de Word
      fileForm(PDF, 'sin-extension'),
    ];
    for (const form of rejected) {
      const { status, body } = await upload(form);
      assert.equal(status, 415);
      assert.equal(body.code, 'file_type_not_allowed');
      assert.deepEqual(body.errors[0].params.allowed, ['.pdf', '.doc', '.docx']);
    }
    assert.equal(await countFiles(), filesBefore);
  });

  it('CA2 and RN-28 accept exactly 10 MB and reject 10 MB plus one byte with 413', async () => {
    const atLimit = await upload(fileForm(pdfOfSize(ATTACHMENT_MAX_BYTES), 'limite.pdf'));
    assert.equal(atLimit.status, 201);
    assert.equal(atLimit.body.data.size, 10 * 1024 * 1024);

    const tooLarge = await upload(fileForm(pdfOfSize(ATTACHMENT_MAX_BYTES + 1), 'grande.pdf'));
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.body.code, 'file_too_large');
  });

  it('answers 422 when the file is missing or comes in another field', async () => {
    const empty = await upload(new FormData());
    assert.equal(empty.status, 422);
    assert.deepEqual(empty.body.errors, [{ field: 'file', code: 'required' }]);
    const wrongField = await upload(fileForm(PDF, 'programa.pdf', 'application/pdf', 'document'));
    assert.equal(wrongField.status, 422);
  });

  it('CA3 lets curriculum development download each document as an attachment', async () => {
    const sent = await insertCourse(server.db, { director });
    const uploaded = await upload(fileForm(PDF, 'diseño "final".pdf'), sent);
    await server.db
      .collection('courses')
      .updateOne({ _id: sent._id }, { $set: { status: 'in_development' } });

    for (const cookie of [cookies.curriculum, cookies.rector, cookies.director]) {
      const { status, headers, response } = await api(
        server,
        'GET',
        `/courses/${sent.id}/attachments/${uploaded.body.data.id}`,
        { cookie },
      );
      assert.equal(status, 200);
      assert.equal(headers.get('content-type'), 'application/pdf');
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      const disposition = headers.get('content-disposition');
      assert.match(disposition, /^attachment; filename=/);
      assert.ok(disposition.includes(encodeURIComponent('diseño final.pdf')));
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), PDF);
    }
  });

  it('CA4 removes an attachment from a draft and deletes its content', async () => {
    const draft = await insertCourse(server.db, { director });
    const uploaded = await upload(fileForm(PDF, 'borrar.pdf'), draft);
    const path = `/courses/${draft.id}/attachments/${uploaded.body.data.id}`;
    const filesBefore = await countFiles();

    const removed = await api(server, 'DELETE', path, { cookie: cookies.director });
    assert.equal(removed.status, 204);
    assert.equal(await countFiles(), filesBefore - 1);
    const list = await api(server, 'GET', `/courses/${draft.id}/attachments`, {
      cookie: cookies.director,
    });
    assert.deepEqual(list.body.data, []);
    assert.equal((await api(server, 'GET', path, { cookie: cookies.director })).status, 404);
    assert.equal((await api(server, 'DELETE', path, { cookie: cookies.director })).status, 404);
  });

  it('only allows adding or removing attachments while the course is a draft', async () => {
    const sent = await insertCourse(server.db, { director });
    const uploaded = await upload(fileForm(PDF, 'programa.pdf'), sent);
    await server.db
      .collection('courses')
      .updateOne({ _id: sent._id }, { $set: { status: 'in_development' } });
    const filesBefore = await countFiles();

    const added = await upload(fileForm(PDF, 'otro.pdf'), sent);
    assert.equal(added.status, 409);
    assert.equal(added.body.code, 'course_not_editable');
    const removed = await api(
      server,
      'DELETE',
      `/courses/${sent.id}/attachments/${uploaded.body.data.id}`,
      { cookie: cookies.director },
    );
    assert.equal(removed.status, 409);
    assert.equal(await countFiles(), filesBefore);
  });

  it('answers 401 without a session, 403 for other roles and 404 for unknown ids', async () => {
    const path = `/courses/${course.id}/attachments`;
    assert.equal((await api(server, 'GET', path)).status, 401);
    assert.equal((await api(server, 'POST', path, { form: fileForm(PDF, 'a.pdf') })).status, 401);
    assert.equal((await upload(fileForm(PDF, 'a.pdf'), course, cookies.curriculum)).status, 403);
    const unknown = await api(server, 'GET', `${path}/${new ObjectId()}`, {
      cookie: cookies.rector,
    });
    assert.equal(unknown.status, 404);
    assert.equal((await api(server, 'GET', `${path}/abc`, { cookie: cookies.rector })).status, 404);
  });
});
