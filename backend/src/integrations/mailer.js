// Envío de correo por SMTP configurable (PV-16). Todo envío tiene tiempo límite (NODE-13).
import nodemailer from 'nodemailer';
import { AppError } from '../lib/errors.js';

const SMTP_TIMEOUT_MS = 10_000;

export function createMailer(env) {
  const isConfigured = Boolean(env.smtp.host && env.mailFrom);
  const transport = isConfigured
    ? nodemailer.createTransport({
        host: env.smtp.host,
        port: env.smtp.port,
        secure: env.smtp.port === 465,
        auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
        connectionTimeout: SMTP_TIMEOUT_MS,
        socketTimeout: SMTP_TIMEOUT_MS,
      })
    : null;

  return {
    /**
     * @param {{ to: string, subject: string, html: string, text: string }} message
     */
    async sendMail(message) {
      if (!transport) throw new AppError(503, 'integration_not_configured');
      await transport.sendMail({ from: env.mailFrom, ...message });
    },
  };
}
