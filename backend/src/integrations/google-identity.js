// Verificación del ID token de Google Identity Services en el servidor (AUTH-02, RF-001).
import { OAuth2Client } from 'google-auth-library';
import { AppError } from '../lib/errors.js';

export function createGoogleIdentity(env) {
  const client = new OAuth2Client();
  return {
    /**
     * Devuelve el correo institucional en minúsculas, o null si la cuenta no es admisible
     * (correo sin verificar, otro dominio o nonce distinto). Lanza si la firma, la audiencia,
     * el emisor o la expiración no son válidos.
     * @param {string} idToken
     * @param {string} [expectedNonce]
     * @returns {Promise<string | null>}
     */
    async verifyCredential(idToken, expectedNonce) {
      if (!env.googleClientId) throw new AppError(503, 'integration_not_configured');
      const ticket = await client.verifyIdToken({ idToken, audience: env.googleClientId });
      const payload = ticket.getPayload();
      const email = String(payload.email ?? '').toLowerCase();
      const domain = env.allowedEmailDomain;
      const isAdmissible =
        payload.email_verified === true &&
        payload.hd === domain &&
        email.endsWith(`@${domain}`) &&
        (!expectedNonce || payload.nonce === expectedNonce);
      return isAdmissible ? email : null;
    },
  };
}
