// Capa de presentación de cursos: entrada por lista blanca y serialización explícita (NODE-05, API-13).
import { COURSE_STATUS } from '../../../../shared/domain/constants.js';
import {
  calculateTotalHours,
  COURSE_EDITABLE_FIELDS,
  COURSE_REFERENCE_FIELDS,
} from '../../../../shared/validation/course-rules.js';
import {
  buildMeta,
  parseListQuery,
  parseObjectId,
  parseOptionalEnum,
  parseOptionalObjectId,
  pickAllowed,
} from '../../lib/http-input.js';
import { toEcommerceResponse } from './course-mapping.js';

/** Campos de sistema: enviarlos produce read_only_field (API-13, SEC-04). */
const READ_ONLY_FIELDS = [
  'id',
  'schoolId',
  'status',
  'codeValidated',
  'totalHours',
  'metadataUpdatedAt',
  'attachments',
  'statusHistory',
  'codeHistory',
  'searchText',
  'createdBy',
  'createdByName',
  'createdAt',
  'updatedAt',
  'submittedAt',
  'approvedAt',
  'approvedBy',
  'productionAt',
  'deactivatedAt',
  'deactivatedBy',
];
const SORTABLE_FIELDS = ['code', 'name', 'updatedAt', 'createdAt'];
const NULLABLE_FIELDS = [
  'complexityLevel',
  'modality',
  'currency',
  'powerCampusName',
  'shortDescription',
  'metaDescription',
  'credits',
  'classHours',
  'extraClassHours',
  'requiredPrerequisites',
  'desiredPrerequisites',
  'belongsToProgram',
  'programName',
  'longDescription',
  'competency',
  'specificCapabilities',
  'entryProfile',
  'exitProfile',
  'metadata',
  'metadataUpdatedAt',
  'submittedAt',
  'approvedAt',
  'productionAt',
  'deactivatedAt',
];
const NULLABLE_ID_FIELDS = [...COURSE_REFERENCE_FIELDS, 'approvedBy', 'deactivatedBy'];

/** Campos opcionales con null cuando no tienen valor (API-20). */
const orNull = (course, fields, convert = (value) => value) =>
  Object.fromEntries(
    fields.map((field) => {
      const value = course[field] ?? null;
      return [field, value === null ? null : convert(value)];
    }),
  );
const toIdString = (id) => id.toString();
const toHistoryResponse = ({ from, to, by, at }) => ({ from, to, by: by.toString(), at });

export function toAttachmentResponse({ fileId, fileName, contentType, size, uploadedAt }) {
  return { id: fileId.toString(), fileName, contentType, size, uploadedAt };
}

/** Fila de los listados (RF-039 CA3, RF-031 CA1). */
export function toCourseListItem(course) {
  return {
    id: course._id.toString(),
    code: course.code ?? null,
    codeRequested: course.codeRequested,
    codeValidated: course.codeValidated,
    name: course.name,
    schoolId: course.schoolId.toString(),
    status: course.status,
    updatedAt: course.updatedAt,
    submittedAt: course.submittedAt ?? null,
  };
}

/**
 * Curso completo con todos los campos conocidos (API-20). Nunca incluye searchText; del autor solo
 * el nombre completo (PV-26, RNF-014). `totalHours` se calcula al responder (RN-16, API-26).
 */
export function toCourseResponse(course) {
  return {
    id: course._id.toString(),
    schoolId: course.schoolId.toString(),
    code: course.code ?? null,
    codeRequested: course.codeRequested,
    codeValidated: course.codeValidated,
    name: course.name,
    status: course.status,
    ...orNull(course, NULLABLE_ID_FIELDS, toIdString),
    ...orNull(course, NULLABLE_FIELDS),
    totalHours: calculateTotalHours(course.classHours, course.extraClassHours),
    keywords: course.keywords ?? [],
    ecommerce: toEcommerceResponse(course.ecommerce),
    attachments: (course.attachments ?? []).map(toAttachmentResponse),
    statusHistory: (course.statusHistory ?? []).map(toHistoryResponse),
    codeHistory: (course.codeHistory ?? []).map(toHistoryResponse),
    createdBy: course.createdBy.toString(),
    createdByName: course.createdByName ?? null,
    createdAt: course.createdAt,
    updatedAt: course.updatedAt,
  };
}

/**
 * @param {object} services
 * @param {ReturnType<import('./courses.service.js').createCoursesService>} services.coursesService
 * @param {ReturnType<import('./course-workflow.service.js').createCourseWorkflowService>} services.workflowService
 * @param {ReturnType<import('./course-attachments.service.js').createCourseAttachmentsService>} services.attachmentsService
 * @param {ReturnType<import('./course-ai.service.js').createCourseAiService>} services.aiService
 */
export function createCoursesController({
  coursesService,
  workflowService,
  attachmentsService,
  aiService,
}) {
  const courseId = (req) => parseObjectId(req.params.courseId);
  const attachmentId = (req) => parseObjectId(req.params.attachmentId);
  const editableInput = (req) => pickAllowed(req.body, COURSE_EDITABLE_FIELDS, READ_ONLY_FIELDS);
  /** Acción de transición: responde 200 con el curso actualizado (API-17). */
  const transition = (action) => async (req, res) => {
    const course = await workflowService[action](courseId(req), req.user);
    res.json({ data: toCourseResponse(course) });
  };

  return {
    async list(req, res) {
      const pagination = parseListQuery(req.query, {
        sortable: SORTABLE_FIELDS,
        defaultSort: '-updatedAt',
      });
      const filters = {
        q: pagination.q,
        schoolId: parseOptionalObjectId(req.query.schoolId, 'schoolId'),
        status: parseOptionalEnum(req.query.status, Object.values(COURSE_STATUS), 'status'),
      };
      const { items, total } = await coursesService.list(filters, pagination, req.user);
      res.json({ data: items.map(toCourseListItem), meta: buildMeta(pagination, total) });
    },

    /** RF-031 CA1: el orden es fijo, por eso `sort` de la petición se ignora. */
    async reviewInbox(req, res) {
      const pagination = parseListQuery(
        { ...req.query, sort: undefined },
        { sortable: ['submittedAt'], defaultSort: 'submittedAt' },
      );
      const filters = {
        q: pagination.q,
        schoolId: parseOptionalObjectId(req.query.schoolId, 'schoolId'),
      };
      const { items, total } = await coursesService.listReviewInbox(filters, pagination);
      res.json({ data: items.map(toCourseListItem), meta: buildMeta(pagination, total) });
    },

    async create(req, res) {
      const course = await coursesService.createDraft(editableInput(req), req.user);
      res
        .status(201)
        .location(`/api/v1/courses/${course._id}`)
        .json({ data: toCourseResponse(course) });
    },

    async getById(req, res) {
      const course = await coursesService.getById(courseId(req), req.user);
      res.json({ data: toCourseResponse(course) });
    },

    async updateDraft(req, res) {
      const course = await coursesService.updateDraft(courseId(req), editableInput(req), req.user);
      res.json({ data: toCourseResponse(course) });
    },

    submit: transition('submit'),
    approve: transition('approve'),
    moveToProduction: transition('moveToProduction'),
    deactivate: transition('deactivate'),

    async setCode(req, res) {
      const input = pickAllowed(req.body, ['code']);
      const course = await workflowService.setCode(courseId(req), input, req.user);
      res.json({ data: toCourseResponse(course) });
    },

    async generateCode(req, res) {
      res.json({ data: await workflowService.generateCode(courseId(req), req.user) });
    },

    async listAttachments(req, res) {
      const attachments = await attachmentsService.list(courseId(req), req.user);
      res.json({ data: attachments.map(toAttachmentResponse) });
    },

    async addAttachment(req, res) {
      const id = courseId(req);
      const attachment = await attachmentsService.add(id, req.file, req.user);
      res
        .status(201)
        .location(`/api/v1/courses/${id}/attachments/${attachment.fileId}`)
        .json({ data: toAttachmentResponse(attachment) });
    },

    /** SEC-13: siempre como descarga (`Content-Disposition: attachment`) con el nombre saneado. */
    async downloadAttachment(req, res) {
      const file = await attachmentsService.getDownload(courseId(req), attachmentId(req), req.user);
      res.attachment(file.fileName).type(file.contentType).set('Content-Length', String(file.size));
      await file.pipeTo(res);
    },

    async removeAttachment(req, res) {
      await attachmentsService.remove(courseId(req), attachmentId(req), req.user);
      res.status(204).end();
    },

    async suggest(req, res) {
      const input = pickAllowed(req.body, ['field', 'courseId']);
      res.json({ data: await aiService.suggest(input, req.user) });
    },
  };
}
