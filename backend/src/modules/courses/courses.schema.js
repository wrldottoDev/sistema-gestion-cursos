// Validador $jsonSchema de la colección courses (11 §6.2, DB-03). Lo aplica la migración 0003.
// Comprueba estructura y límites, no la obligatoriedad del envío: eso lo valida el servicio (RF-030).
import {
  ATTACHMENT_MAX_BYTES,
  COMPLEXITY_LEVELS,
  COURSE_STATUS,
  CURRENCIES,
  MODALITIES,
  TEXT_LIMITS,
} from '../../../../shared/domain/constants.js';
import {
  COURSE_NAME_LIMITS,
  CREDITS_RANGE,
  HOURS_RANGE,
} from '../../../../shared/validation/course-rules.js';

const STATUSES = Object.values(COURSE_STATUS);
/** RN-28: tipo de contenido canónico por extensión permitida. */
export const ATTACHMENT_TYPES = Object.freeze({
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});

const nullableId = { bsonType: ['objectId', 'null'] };
const nullableText = { bsonType: ['string', 'null'] };
const nullableDate = { bsonType: ['date', 'null'] };
const nullableInt = ({ min, max }) => ({ bsonType: ['int', 'null'], minimum: min, maximum: max });
const limitedText = (maxLength) => ({ bsonType: ['string', 'null'], maxLength });
const historyOf = (from, to) => ({
  bsonType: 'array',
  items: {
    bsonType: 'object',
    required: ['from', 'to', 'by', 'at'],
    properties: { from, to, by: { bsonType: 'objectId' }, at: { bsonType: 'date' } },
  },
});

export const coursesValidator = {
  $jsonSchema: {
    bsonType: 'object',
    additionalProperties: false,
    required: [
      '_id',
      'schoolId',
      'name',
      'status',
      'codeRequested',
      'codeValidated',
      'keywords',
      'attachments',
      'statusHistory',
      'codeHistory',
      'searchText',
      'createdBy',
      'createdAt',
      'updatedAt',
    ],
    // RN-07: código obligatorio salvo que se solicite a Desarrollo Curricular.
    anyOf: [{ required: ['code'] }, { properties: { codeRequested: { enum: [true] } } }],
    properties: {
      _id: { bsonType: 'objectId' },
      schoolId: { bsonType: 'objectId' },
      code: { bsonType: 'string', pattern: '^[A-Z]{2,5}-[0-9]{2,4}$' }, // PV-08
      codeRequested: { bsonType: 'bool' },
      codeValidated: { bsonType: 'bool' },
      name: {
        bsonType: 'string',
        minLength: COURSE_NAME_LIMITS.min,
        maxLength: COURSE_NAME_LIMITS.max,
      },
      status: { enum: STATUSES },
      sfiaAreaId: nullableId,
      topicId: nullableId,
      learningMethodologyId: nullableId, // PV-11: el texto asistido por Gemini no se persiste
      certificationId: nullableId,
      certifyingBodyId: nullableId,
      complexityLevel: { enum: [...COMPLEXITY_LEVELS, null] },
      modality: { enum: [...MODALITIES, null] },
      currency: { enum: [...CURRENCIES, null] }, // PV-25: opcional
      powerCampusName: limitedText(TEXT_LIMITS.powerCampusName), // RN-17
      shortDescription: limitedText(TEXT_LIMITS.shortDescription), // RN-18
      metaDescription: limitedText(TEXT_LIMITS.metaDescription), // RN-19
      credits: nullableInt(CREDITS_RANGE),
      classHours: nullableInt(HOURS_RANGE),
      extraClassHours: nullableInt(HOURS_RANGE),
      requiredPrerequisites: nullableText,
      desiredPrerequisites: nullableText,
      belongsToProgram: { bsonType: ['bool', 'null'] },
      programName: nullableText,
      longDescription: nullableText,
      competency: nullableText,
      specificCapabilities: nullableText,
      entryProfile: nullableText,
      exitProfile: nullableText,
      metadata: nullableText, // PV-09: texto libre
      metadataUpdatedAt: nullableDate,
      keywords: {
        bsonType: 'array',
        uniqueItems: true,
        items: { bsonType: 'string', minLength: 1 },
      },
      ecommerce: {
        bsonType: ['object', 'null'],
        additionalProperties: false,
        required: ['isOpen'],
        properties: {
          isOpen: { bsonType: 'bool' },
          startDate: nullableDate,
          endDate: nullableDate,
        },
      },
      attachments: {
        bsonType: 'array',
        items: {
          bsonType: 'object',
          additionalProperties: false,
          required: ['fileId', 'fileName', 'contentType', 'size', 'uploadedAt', 'uploadedBy'],
          properties: {
            fileId: { bsonType: 'objectId' },
            fileName: { bsonType: 'string', minLength: 1, maxLength: 255 },
            contentType: { enum: Object.values(ATTACHMENT_TYPES) },
            size: { bsonType: ['int', 'long'], minimum: 1, maximum: ATTACHMENT_MAX_BYTES }, // RN-28
            uploadedAt: { bsonType: 'date' },
            uploadedBy: { bsonType: 'objectId' },
          },
        },
      },
      statusHistory: historyOf({ enum: [...STATUSES, null] }, { enum: STATUSES }),
      codeHistory: historyOf(nullableText, { bsonType: 'string' }), // RF-032 CA2
      searchText: { bsonType: 'string' },
      createdBy: { bsonType: 'objectId' },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
      submittedAt: nullableDate,
      approvedAt: nullableDate,
      approvedBy: nullableId,
      productionAt: nullableDate,
      deactivatedAt: nullableDate,
      deactivatedBy: nullableId,
    },
  },
};
