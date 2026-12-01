// Único archivo autorizado a escribir en consola (NODE-12). Una línea JSON por evento.

function serialize(_key, value) {
  return value instanceof Error
    ? { name: value.name, message: value.message, code: value.code, stack: value.stack }
    : value;
}

function write(level, msg, fields = {}) {
  const line = JSON.stringify({ level, time: new Date().toISOString(), msg, ...fields }, serialize);
  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export const logger = Object.freeze({
  info: (msg, fields) => write('info', msg, fields),
  warn: (msg, fields) => write('warn', msg, fields),
  error: (msg, fields) => write('error', msg, fields),
});
