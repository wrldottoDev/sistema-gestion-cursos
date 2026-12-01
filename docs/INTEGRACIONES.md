# Integraciones externas

> **Estado:** Vigente · **Última revisión:** 2026-11-30 · Requerimiento RNF-053 (SGC-214)

Cómo configurar cada servicio externo y qué hace el sistema cuando falla. Todas las claves van en `.env` (ver `.env.example`); ninguna llega al navegador salvo el identificador público de Google.

Sin configurar, la aplicación arranca igual: la opción afectada responde `503 integration_not_configured` y la interfaz la muestra como no disponible. En producción `backend/src/config/load-env.js` exige todas las variables.

## Google Identity Services (RF-001)

| Variable | Uso |
|---|---|
| `GOOGLE_CLIENT_ID` | Identificador del cliente OAuth tipo "Aplicación web". Es público: lo entrega `GET /api/v1/auth/google/config`. |
| `ALLOWED_EMAIL_DOMAIN` | Dominio aceptado (`ucenfotec.ac.cr`). |

Configuración en Google Cloud Console:

1. Cree un cliente OAuth 2.0 de tipo "Aplicación web".
2. En "Orígenes autorizados de JavaScript" agregue el valor de `APP_BASE_URL`, por ejemplo `http://localhost:3000`.
3. Copie el identificador del cliente en `GOOGLE_CLIENT_ID`.

Funcionamiento (`backend/src/integrations/google-identity.js`): el navegador obtiene un ID token con un `nonce` emitido por el servidor y lo envía a `POST /api/v1/auth/google`. El servidor verifica firma, audiencia, emisor, expiración, `nonce`, correo verificado y dominio (`hd`). Solo inicia sesión si el correo ya está registrado; nunca crea usuarios.

| Situación | Respuesta | Interfaz |
|---|---|---|
| Sin `GOOGLE_CLIENT_ID` | 503 `integration_not_configured` | Aviso de que Google no está disponible; queda el inicio con correo y contraseña |
| Token inválido o vencido | 401 `invalid_google_token` | Aviso de error, permanece en el inicio de sesión (RF-001 CA4) |
| Cuenta de otro dominio o no registrada | 403 `account_not_authorized` | "Su cuenta no está autorizada" (RF-001 CA2 y CA3) |

La política de seguridad de contenido (`backend/src/middlewares/security-headers.js`) ya permite `https://accounts.google.com/gsi/`.

## Gemini (RF-028, RF-029)

| Variable | Uso |
|---|---|
| `GEMINI_API_KEY` | Clave de la API de Google AI Studio. Solo la usa el servidor. |
| `GEMINI_MODEL` | Modelo (por defecto `gemini-3.1-flash-lite`; los modelos disponibles cambian, consúltelos en Google AI Studio). |
| `GEMINI_TIMEOUT_MS` | Tiempo máximo por sugerencia (por defecto 15 000 ms). |

Funcionamiento (`backend/src/integrations/gemini.js` y `modules/courses/course-ai.service.js`): `POST /api/v1/ai/suggestions` arma la instrucción del sistema aparte del texto del usuario y devuelve una propuesta editable. Nada se guarda hasta que la persona acepta la propuesta y guarda el paso.

| Situación | Respuesta | Interfaz |
|---|---|---|
| Sin clave | 503 `integration_not_configured` | Aviso "no disponible"; el formulario sigue igual |
| Error del servicio o respuesta vacía | 502 `ai_unavailable` | Aviso de error sin perder lo digitado (RF-030 CA2) |
| Tiempo agotado | 504 `ai_timeout` | Igual que el anterior |

## Correo SMTP (RF-036, RF-038)

| Variable | Uso |
|---|---|
| `SMTP_HOST`, `SMTP_PORT` | Servidor y puerto (587 con STARTTLS; 465 usa TLS directo). |
| `SMTP_USER`, `SMTP_PASS` | Credenciales, si el servidor las pide. |
| `MAIL_FROM` | Remitente visible. |

Para Gmail o Google Workspace: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587` y una contraseña de aplicación en `SMTP_PASS`.

Funcionamiento (`backend/src/integrations/mailer.js` y `modules/notifications/notifications.service.js`): al enviar un curso se avisa a Desarrollo Curricular; al aprobarlo, a Vicerrectoría y al Director de la escuela. El correo se manda después de confirmar el cambio de estado, con 10 s de tiempo límite.

| Situación | Efecto |
|---|---|
| Sin configurar o el servidor SMTP falla | El curso conserva su nuevo estado. Se registra `email_failed` en el log con el evento y el id del curso. |

## Notificación de escritorio (RF-037)

No necesita configuración. Desarrollo Curricular recibe los cursos enviados por `GET /api/v1/notifications/stream` (Server-Sent Events) mientras tiene una página abierta. El aviso aparece como mensaje en pantalla, en el panel de avisos y, si el navegador lo permite, como notificación de escritorio.

## Python para la carga CSV (RF-017)

| Variable | Uso |
|---|---|
| `PYTHON_BIN` | Intérprete de Python 3 (por defecto `python3`). |

Funcionamiento (`backend/src/integrations/python-csv.js`): se ejecuta `backend/scripts/python/process_csv.py` sin shell, en modo aislado (`-I`) y con 10 s de tiempo límite. Si Python no está o falla, la carga responde 500 `csv_processor_failed` y no se guarda ninguna fila.
