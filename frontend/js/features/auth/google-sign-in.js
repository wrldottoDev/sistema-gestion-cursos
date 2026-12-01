// Botón de Google Identity Services (RF-001). El navegador solo entrega el ID token: quien lo
// verifica y decide el acceso es el servidor (AUTH-02, AUTH-04).
/* global google */
import { getLanguage } from '../../core/i18n.js';
import { getGoogleConfig, loginWithGoogle } from './auth.api.js';

const GIS_LOAD_TIMEOUT_MS = 5000;

/** Espera a que termine de cargar el script externo de Google; rechaza si no responde (RF-001 CA4). */
function waitForGoogleScript() {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const check = () => {
      if (window.google?.accounts?.id) resolve();
      else if (Date.now() - startedAt > GIS_LOAD_TIMEOUT_MS)
        reject(new Error('Google Identity Services no cargó'));
      else setTimeout(check, 100);
    };
    check();
  });
}

/**
 * Dibuja el botón oficial y conecta el flujo de inicio de sesión.
 * @param {HTMLElement} container
 * @param {{ onSuccess: (homePath: string) => void, onError: (error: unknown) => void }} handlers
 */
export async function mountGoogleSignIn(container, { onSuccess, onError }) {
  const { data } = await getGoogleConfig(); // { clientId, nonce }
  await waitForGoogleScript();
  google.accounts.id.initialize({
    client_id: data.clientId,
    nonce: data.nonce,
    callback: async ({ credential }) => {
      try {
        const response = await loginWithGoogle(credential);
        onSuccess(response.data.homePath);
      } catch (error) {
        onError(error); // A-04 cuenta no autorizada · A-05 sin respuesta
      }
    },
  });
  google.accounts.id.renderButton(container, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    locale: getLanguage(), // AUTH-23
  });
}
