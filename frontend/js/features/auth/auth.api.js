// Llamadas HTTP de autenticación (JS-08): no tocan el DOM.
import { apiGet, apiPost } from '../../core/api-client.js';

export const login = (credentials) => apiPost('/auth/login', credentials);
export const getGoogleConfig = () => apiGet('/auth/google/config');
export const loginWithGoogle = (credential) => apiPost('/auth/google', { credential });
