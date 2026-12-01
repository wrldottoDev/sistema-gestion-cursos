// Validación pura de la configuración: recibe las variables y no lee process.env, para poder probarla.
const REQUIRED = ['MONGODB_URI', 'MONGODB_DB_NAME', 'SESSION_SECRET'];
const REQUIRED_IN_PRODUCTION = [
  'APP_BASE_URL',
  'GOOGLE_CLIENT_ID',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'SMTP_HOST',
  'SMTP_USER',
  'SMTP_PASS',
  'MAIL_FROM',
];

function isBlank(value) {
  return value === undefined || value.trim() === '';
}

function parsePort(rawPort) {
  const port = rawPort === undefined ? 3000 : Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`El puerto "${rawPort}" no es válido.`);
  }
  return port;
}

/**
 * Valida las variables de entorno y devuelve la configuración congelada de la aplicación.
 * @param {Record<string, string | undefined>} source Normalmente process.env.
 */
export function loadEnv(source) {
  const isProduction = source.NODE_ENV === 'production';
  const required = [...REQUIRED, ...(isProduction ? REQUIRED_IN_PRODUCTION : [])];
  const missing = required.filter((name) => isBlank(source[name]));
  if (missing.length > 0) {
    throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
  }
  if (source.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET debe tener al menos 32 caracteres');
  }

  const port = parsePort(source.PORT);
  return Object.freeze({
    nodeEnv: source.NODE_ENV ?? 'development',
    isProduction,
    port,
    // En desarrollo se deduce del puerto; en producción es obligatoria (enlaces de correo y defensa CSRF).
    appBaseUrl: source.APP_BASE_URL ?? `http://localhost:${port}`,
    mongodbUri: source.MONGODB_URI,
    mongodbDbName: source.MONGODB_DB_NAME,
    sessionSecret: source.SESSION_SECRET,
    sessionMaxAgeMs: Number(source.SESSION_MAX_AGE_MS ?? 30 * 60 * 1000), // PV-03
    googleClientId: source.GOOGLE_CLIENT_ID,
    allowedEmailDomain: source.ALLOWED_EMAIL_DOMAIN ?? 'ucenfotec.ac.cr',
    geminiApiKey: source.GEMINI_API_KEY,
    geminiModel: source.GEMINI_MODEL ?? 'gemini-3.1-flash-lite',
    geminiTimeoutMs: Number(source.GEMINI_TIMEOUT_MS ?? 15_000),
    smtp: Object.freeze({
      host: source.SMTP_HOST,
      port: Number(source.SMTP_PORT ?? 587),
      user: source.SMTP_USER,
      pass: source.SMTP_PASS,
    }),
    mailFrom: source.MAIL_FROM,
    pythonBin: source.PYTHON_BIN ?? 'python3',
    // Solo la usa npm run db:seed para crear usuarios de prueba en desarrollo.
    seedUserPassword: source.SEED_USER_PASSWORD,
  });
}
