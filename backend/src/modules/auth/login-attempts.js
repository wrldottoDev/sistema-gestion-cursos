// Límite de intentos fallidos de inicio de sesión local (SEC-23, AUTH-21).
// ponytail: registro en memoria, válido para un solo proceso; con varias instancias usar un almacén compartido.

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

export function createLoginAttempts({ clock = () => new Date() } = {}) {
  const failuresByKey = new Map();

  function activeEntry(key) {
    const entry = failuresByKey.get(key);
    if (entry && clock().getTime() - entry.firstAt >= WINDOW_MS) {
      failuresByKey.delete(key);
      return undefined;
    }
    return entry;
  }

  return {
    isBlocked: (key) => (activeEntry(key)?.count ?? 0) >= MAX_FAILURES,
    registerFailure(key) {
      const entry = activeEntry(key) ?? { count: 0, firstAt: clock().getTime() };
      failuresByKey.set(key, { ...entry, count: entry.count + 1 });
    },
    reset: (key) => failuresByKey.delete(key),
  };
}
