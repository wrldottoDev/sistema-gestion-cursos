// Composición de la aplicación: middlewares en el orden de 09 §7.1 y módulos con sus dependencias.
// No conecta ni escucha (NODE-02): las pruebas de integración la levantan en un puerto efímero.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { createFilesStore } from './db/files-store.js';
import { createGoogleIdentity } from './integrations/google-identity.js';
import { hashPassword, verifyPassword } from './lib/passwords.js';
import { apiNotFound, errorHandler } from './middlewares/error-handler.js';
import { requestId } from './middlewares/request-id.js';
import { securityHeaders } from './middlewares/security-headers.js';
import { noStore, verifyOrigin } from './middlewares/verify-origin.js';
import { createAuthController } from './modules/auth/auth.controller.js';
import { createAuthRouter, createMeRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createGuards } from './modules/auth/guards.js';
import { createLoginAttempts } from './modules/auth/login-attempts.js';
import { createSessionMiddleware } from './modules/auth/session.js';
import { createSessionsRepository } from './modules/auth/sessions.repository.js';
import { createNotificationStream } from './modules/notifications/notification-stream.js';
import { createNotificationsRouter } from './modules/notifications/notifications.routes.js';
import { createUsersController } from './modules/users/users.controller.js';
import { createUsersRepository } from './modules/users/users.repository.js';
import { createUsersRouter } from './modules/users/users.routes.js';
import { createUsersService } from './modules/users/users.service.js';
// [imports:catalogs] Módulo de catálogos (SGC-221): sus imports van debajo de esta línea.
import { createCsvProcessor } from './integrations/python-csv.js';
import { createCatalogsController } from './modules/catalogs/catalogs.controller.js';
import { createCatalogsRepository } from './modules/catalogs/catalogs.repository.js';
import { createCatalogsRouter } from './modules/catalogs/catalogs.routes.js';
import { createCatalogsService } from './modules/catalogs/catalogs.service.js';

// [imports:courses] Módulo de cursos (SGC-228): sus imports van debajo de esta línea.
import { createGemini } from './integrations/gemini.js';
import { createMailer } from './integrations/mailer.js';
import { logger } from './lib/logger.js';
import { createCourseAccess } from './modules/courses/course-access.js';
import { createCourseAiService } from './modules/courses/course-ai.service.js';
import { createCourseAttachmentsService } from './modules/courses/course-attachments.service.js';
import { createCourseWorkflowService } from './modules/courses/course-workflow.service.js';
import { createCoursesController } from './modules/courses/courses.controller.js';
import { createCoursesRepository } from './modules/courses/courses.repository.js';
import {
  createAiRouter,
  createCoursesRouter,
  createReviewInboxRouter,
} from './modules/courses/courses.routes.js';
import { createCoursesService } from './modules/courses/courses.service.js';
import { createNotificationsService } from './modules/notifications/notifications.service.js';
import { createReportsController } from './modules/reports/reports.controller.js';
import { createReportsRepository } from './modules/reports/reports.repository.js';
import { createReportsRouter } from './modules/reports/reports.routes.js';
import { createReportsService } from './modules/reports/reports.service.js';

const dir = (relative) => fileURLToPath(new URL(relative, import.meta.url));

/**
 * @param {object} deps
 * @param {ReturnType<import('./config/load-env.js').loadEnv>} deps.env
 * @param {import('mongodb').Db} deps.db
 * @param {import('mongodb').MongoClient} deps.mongoClient
 * @param {string} deps.dummyPasswordHash Hash de relleno para el inicio de sesión (AUTH-05).
 * @param {{ googleIdentity?: object, mailer?: object, gemini?: object }} [deps.integrations]
 *   Dobles de las integraciones externas para las pruebas (TEST-05).
 */
export function createApp({ env, db, mongoClient, dummyPasswordHash, integrations = {} }) {
  const app = express();
  if (env.isProduction) app.set('trust proxy', 1);

  app.use(securityHeaders());
  app.use(requestId);
  app.use(express.static(dir('../../frontend/'), { extensions: ['html'] }));
  app.use('/shared', express.static(dir('../../shared/')));

  const api = express.Router();
  api.use(noStore);
  api.use(express.json({ limit: '100kb' }));
  api.use(createSessionMiddleware({ env, mongoClient }));
  api.use(verifyOrigin(env));

  const googleIdentity = integrations.googleIdentity ?? createGoogleIdentity(env);
  const filesStore = createFilesStore(db);

  // Los módulos se necesitan entre sí; estas funciones se resuelven al llamarse, no al componer (ARC-06).
  const services = {};
  const usersService = createUsersService({
    usersRepository: createUsersRepository(db),
    filesStore,
    hashPassword,
    revokeSessions: createSessionsRepository(db).deleteByUserId,
    schoolExists: (schoolId) => services.schoolExists(schoolId),
    countCoursesCreatedBy: (userId) => services.countCoursesCreatedBy(userId),
  });
  const guards = createGuards({ usersService });
  const notificationStream = createNotificationStream();

  // Valores usados mientras los módulos de catálogos y cursos no estén integrados en la rama.
  services.schoolExists = async () => true;
  services.countCoursesCreatedBy = async () => 0;

  const authService = createAuthService({
    usersService,
    verifyPassword,
    dummyPasswordHash,
    googleIdentity,
    loginAttempts: createLoginAttempts(),
  });
  const authController = createAuthController({ authService, usersService, env });
  api.use('/auth', createAuthRouter(authController, guards));
  api.use('/me', createMeRouter(authController, guards));
  api.use('/users', createUsersRouter(createUsersController(usersService), guards));
  api.use('/notifications', createNotificationsRouter(notificationStream, guards));

  // [module:catalogs] Composición y rutas del módulo de catálogos (SGC-221) debajo de esta línea.
  // El módulo de cursos reasigna services.countCoursesUsing en su bloque (DB-12).
  services.countCoursesUsing = async () => 0;
  const catalogsService = createCatalogsService({
    catalogsRepository: createCatalogsRepository(db),
    countCoursesUsing: (referenceField, itemId) =>
      services.countCoursesUsing(referenceField, itemId),
    countUsersBySchool: usersService.countBySchool,
    processCsv: createCsvProcessor({ pythonBin: env.pythonBin }),
  });
  services.schoolExists = catalogsService.schoolExists;
  api.use('/catalogs', createCatalogsRouter(createCatalogsController(catalogsService), guards));

  // [module:courses] Composición y rutas del módulo de cursos (SGC-228) debajo de esta línea.
  const mailer = integrations.mailer ?? createMailer(env);
  const gemini = integrations.gemini ?? createGemini(env);
  const notifications = createNotificationsService({
    mailer,
    usersService,
    publish: notificationStream.publish,
    logger,
    env,
  });
  const coursesRepository = createCoursesRepository(db);
  const courseAccess = createCourseAccess({ coursesRepository, usersService });
  const courseDeps = { coursesRepository, access: courseAccess, catalogs: catalogsService };
  const coursesService = createCoursesService(courseDeps);
  const coursesController = createCoursesController({
    coursesService,
    workflowService: createCourseWorkflowService({ ...courseDeps, notifications, logger }),
    attachmentsService: createCourseAttachmentsService({ ...courseDeps, filesStore }),
    aiService: createCourseAiService({ ...courseDeps, gemini }),
  });
  services.countCoursesCreatedBy = coursesService.countCoursesCreatedBy;
  services.countCoursesUsing = coursesService.countCoursesUsing;
  api.use('/courses', createCoursesRouter(coursesController, guards));
  api.use('/review-inbox', createReviewInboxRouter(coursesController, guards));
  api.use('/ai', createAiRouter(coursesController, guards));
  // Reportes (SGC-145, SGC-146): solo lectura sobre courses y schools.
  const reportsService = createReportsService({ reportsRepository: createReportsRepository(db) });
  api.use('/reports', createReportsRouter(createReportsController(reportsService), guards));

  api.use(apiNotFound);
  app.use('/api/v1', api);
  app.use(errorHandler);
  return app;
}
