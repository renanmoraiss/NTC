import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readArchiveCategoryTitles } from './archive-taxonomy.mts';

const source = readFileSync(new URL('../../web/src/lib/archive.ts', import.meta.url), 'utf8');
const expected = {
  compositos: 'Compósitos',
  eventos: 'Eventos',
  cursos: 'Cursos',
  'ultimas-noticias': 'Últimas Notícias',
};

// Original extraction, used only as a differential oracle for valid source text.
function legacy(text) {
  const match = /export const archiveCategories = \{([\s\S]*?)\} as const;/.exec(text);
  return Object.fromEntries(
    [...match[1].matchAll(/^  (?:'([^']+)'|([a-z]+)): '([^']+)',/gm)].map((item) => [
      item[1] || item[2],
      item[3],
    ]),
  );
}

test('real archive source retains titles, order and historical JSON on LF and CRLF', () => {
  for (const text of [source, source.replaceAll('\n', '\r\n')]) {
    const actual = readArchiveCategoryTitles(text);
    assert.deepEqual(actual, expected);
    assert.equal(JSON.stringify(actual), JSON.stringify(legacy(text)));
    assert.deepEqual(Object.keys(actual), Object.keys(expected));
  }
});

test('keeps source order and does not execute application code', () => {
  const reordered = source.replace("  eventos: 'Eventos',\n  cursos: 'Cursos',", "  cursos: 'Cursos',\n  eventos: 'Eventos',");
  const text = "throw new Error('not executable');\n" + reordered;
  assert.equal(JSON.stringify(readArchiveCategoryTitles(text)), JSON.stringify(legacy(text)));
  assert.deepEqual(Object.keys(readArchiveCategoryTitles(text)), ['compositos', 'cursos', 'eventos', 'ultimas-noticias']);
  const result = readArchiveCategoryTitles(source);
  result.cursos = 'Changed';
  assert.deepEqual(readArchiveCategoryTitles(source), expected);
});

test('rejects incomplete, duplicated or unrecognized literal entries', () => {
  for (const changed of [
    source.replace("  cursos: 'Cursos',\n", ''),
    source.replace("  cursos: 'Cursos',", "  cursos: 'Cursos',\n  cursos: 'Duplicado',"),
    source.replace("  cursos: 'Cursos',", "  cursos: '',"),
    source.replace("  cursos: 'Cursos',", "  cursos: '  ',"),
    source.replace("  cursos: 'Cursos',", "  cursos: 'Cursos',\n  other: 'Other',"),
    source.replace("  cursos: 'Cursos',", "  cursos: 'Cursos',\n  ...other,"),
    source.replace("  cursos: 'Cursos',", "  cursos: 'Cursos',\n  ['other']: 'Other',"),
    source.replace("  cursos: 'Cursos',", "  cursos: 'Cursos',\n  // unreviewed"),
  ]) assert.throws(() => readArchiveCategoryTitles(changed), /Taxonomia editorial alterada/);
});

test('rejects missing or ambiguous declarations', () => {
  for (const text of [null, {}, '', source.replace('archiveCategories =', 'other ='), source + '\n' + source]) {
    assert.throws(() => readArchiveCategoryTitles(text), /Taxonomia editorial não reconhecida/);
  }
});
