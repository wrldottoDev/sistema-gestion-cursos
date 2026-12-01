// Crea la colección con su validador estricto o actualiza el validador si ya existe (DB-03).
export async function ensureCollection(db, name, validator) {
  const options = { validator, validationLevel: 'strict', validationAction: 'error' };
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (exists) await db.command({ collMod: name, ...options });
  else await db.createCollection(name, options);
}
