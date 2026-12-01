// Normalización para búsquedas sin mayúsculas ni tildes (DB-14, RF-007, RF-016, RF-041).

/** "Programación  Web" → "programacion web". */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Escapa los metacaracteres para usar el término dentro de una expresión regular. */
export function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
