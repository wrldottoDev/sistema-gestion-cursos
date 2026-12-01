import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

const load = async (language) =>
  JSON.parse(
    await readFile(new URL(`../../../../frontend/i18n/${language}.json`, import.meta.url), 'utf8'),
  );

/** Aplana el diccionario a { 'a.b.c': 'texto' }. */
function flatten(node, prefix = '') {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string' ? [[`${prefix}${key}`, value]] : flatten(value, `${prefix}${key}.`),
  );
}

const markersOf = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('RF-044 I18N-02 dictionaries', () => {
  it('es.json and en.json have exactly the same keys', async () => {
    const es = Object.fromEntries(flatten(await load('es')));
    const en = Object.fromEntries(flatten(await load('en')));
    assert.deepEqual(Object.keys(en).sort(), Object.keys(es).sort());
  });

  it('no text is empty and both languages use the same {markers}', async () => {
    const es = Object.fromEntries(flatten(await load('es')));
    const en = Object.fromEntries(flatten(await load('en')));
    for (const [key, text] of Object.entries(es)) {
      assert.notEqual(text.trim(), '', `es ${key}`);
      assert.notEqual(en[key].trim(), '', `en ${key}`);
      assert.deepEqual(markersOf(en[key]), markersOf(text), key);
    }
  });
});
