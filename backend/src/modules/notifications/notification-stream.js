// Canal Server-Sent Events para avisos de escritorio (RF-037 CA4, PV-05).
// ponytail: registro en memoria, válido para un solo proceso; con varias instancias usar pub/sub.

const HEARTBEAT_MS = 25_000;

export function createNotificationStream() {
  const clientsByUserId = new Map();

  return {
    /** Mantiene abierta la respuesta y la registra para el usuario autenticado. */
    open(req, res) {
      res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.flushHeaders();
      const userId = req.user.id.toString();
      const clients = clientsByUserId.get(userId) ?? new Set();
      clients.add(res);
      clientsByUserId.set(userId, clients);
      const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
      req.on('close', () => {
        clearInterval(heartbeat);
        clients.delete(res);
      });
    },

    /** Envía un evento a todas las conexiones abiertas de los usuarios indicados. */
    publish(userIds, event, payload) {
      for (const userId of userIds) {
        for (const res of clientsByUserId.get(userId) ?? []) {
          res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
        }
      }
    },
  };
}
