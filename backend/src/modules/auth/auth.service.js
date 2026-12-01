// Reglas de autenticación: inicio local (RF-002) y con Google (RF-001). No conoce HTTP (ARC-04).
import { AppError, assertValid } from '../../lib/errors.js';
import { validateLoginInput } from '../../../../shared/validation/user-rules.js';

/**
 * @param {object} deps
 * @param {{ findByEmail: (email: string) => Promise<object | null> }} deps.usersService
 * @param {(password: string, hash: string) => Promise<boolean>} deps.verifyPassword
 * @param {string} deps.dummyPasswordHash Hash de relleno para igualar el tiempo de respuesta (AUTH-05).
 * @param {{ verifyCredential: (idToken: string, nonce?: string) => Promise<string | null> }} deps.googleIdentity
 * @param {ReturnType<import('./login-attempts.js').createLoginAttempts>} deps.loginAttempts
 */
export function createAuthService({
  usersService,
  verifyPassword,
  dummyPasswordHash,
  googleIdentity,
  loginAttempts,
}) {
  return {
    /**
     * Inicio de sesión local. Responde siempre el mismo error si el correo no existe o la contraseña
     * es incorrecta (RNF-011).
     * @param {unknown} email
     * @param {unknown} password
     * @param {string} clientKey Identificador del cliente para limitar intentos (IP).
     */
    async login(email, password, clientKey) {
      const hasInvalidTypes = [email, password].some((field) => typeof field !== 'string');
      // Los tipos no textuales (por ejemplo { "$ne": null }) se rechazan antes de tocar la base (SEC-05).
      assertValid(
        hasInvalidTypes
          ? [{ field: 'email', code: 'invalid_format', params: { format: 'email' } }]
          : [],
      );
      assertValid(validateLoginInput({ email, password }));

      const normalizedEmail = email.trim().toLowerCase();
      const attemptKey = `${clientKey}|${normalizedEmail}`;
      if (loginAttempts.isBlocked(attemptKey)) throw new AppError(429, 'too_many_requests');

      const user = await usersService.findByEmail(normalizedEmail);
      const hashToVerify = user?.passwordHash ?? dummyPasswordHash;
      const isPasswordValid = await verifyPassword(password, hashToVerify);

      if (!user?.passwordHash || !isPasswordValid) {
        loginAttempts.registerFailure(attemptKey);
        throw new AppError(401, 'invalid_credentials');
      }
      loginAttempts.reset(attemptKey);
      return user;
    },

    /**
     * Inicio con Google: solo cuenta el ID token verificado en el servidor (AUTH-02, AUTH-04).
     * Nunca crea usuarios (RF-001 CA2).
     */
    async loginWithGoogle(credential, expectedNonce) {
      if (typeof credential !== 'string' || credential === '') {
        throw new AppError(401, 'invalid_google_token');
      }
      let email;
      try {
        email = await googleIdentity.verifyCredential(credential, expectedNonce);
      } catch (error) {
        if (error instanceof AppError) throw error; // integración sin configurar (503)
        throw new AppError(401, 'invalid_google_token', { cause: error });
      }
      const user = email ? await usersService.findByEmail(email) : null;
      if (!user) throw new AppError(403, 'account_not_authorized'); // RF-001 CA2 y CA3
      return user;
    },
  };
}
