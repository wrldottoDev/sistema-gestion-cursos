// Avisos por correo y de escritorio (RF-036 a RF-038). Se llaman después de confirmar el cambio en la
// base y nunca rechazan: un fallo se registra y no revierte el curso (NODE-14, RNF-024).
import { ROLES } from '../../../../shared/domain/constants.js';
import { buildCourseEmail } from './email-templates.js';

/**
 * @param {object} deps
 * @param {{ sendMail: (message: object) => Promise<void> }} deps.mailer
 * @param {{ listRecipientsByRole: Function, findDirectorBySchool: Function }} deps.usersService
 * @param {(userIds: string[], event: string, payload: object) => void} deps.publish Canal SSE.
 * @param {{ error: Function }} deps.logger
 * @param {{ appBaseUrl: string }} deps.env
 */
export function createNotificationsService({ mailer, usersService, publish, logger, env }) {
  async function sendEmails(event, recipients, { course, schoolName }) {
    const results = await Promise.allSettled(
      recipients.map((recipient) =>
        mailer.sendMail({
          to: recipient.email,
          ...buildCourseEmail(event, {
            language: recipient.preferredLanguage,
            course,
            schoolName,
            appBaseUrl: env.appBaseUrl,
          }),
        }),
      ),
    );
    for (const result of results.filter(({ status }) => status === 'rejected')) {
      logger.error('email_failed', {
        event: `course_${event}`,
        courseId: course._id.toString(),
        error: result.reason,
      });
    }
  }

  function logUnexpected(event, course) {
    return (error) =>
      logger.error('notification_failed', { event, courseId: course._id.toString(), error });
  }

  return {
    /**
     * RF-036 y RF-037: correo y aviso de escritorio a Desarrollo Curricular al enviarse un curso.
     * @param {{ course: object, schoolName: string }} data
     */
    courseSubmitted({ course, schoolName }) {
      return (async () => {
        const recipients = await usersService.listRecipientsByRole(ROLES.CURRICULUM_DEVELOPMENT);
        publish(
          recipients.map((recipient) => recipient._id.toString()),
          'course_submitted',
          { courseId: course._id.toString(), code: course.code ?? null, name: course.name },
        );
        await sendEmails('submitted', recipients, { course, schoolName });
      })().catch(logUnexpected('course_submitted', course));
    },

    /**
     * RF-038: correo al Director de la escuela del curso y a Vicerrectoría al aprobarse.
     * @param {{ course: object, schoolName: string }} data
     */
    courseApproved({ course, schoolName }) {
      return (async () => {
        const [director, viceRectors] = await Promise.all([
          usersService.findDirectorBySchool(course.schoolId),
          usersService.listRecipientsByRole(ROLES.VICE_RECTOR),
        ]);
        const recipients = [...(director ? [director] : []), ...viceRectors];
        await sendEmails('approved', recipients, { course, schoolName });
      })().catch(logUnexpected('course_approved', course));
    },
  };
}
