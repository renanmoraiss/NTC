import assert from 'node:assert/strict';
import test from 'node:test';
import { readEligibleMedia, referencesAllowed, publicationMedia, repairBlockedReferences } from './native-draft-structure.mts';

const image = (media) => ({ blockType: 'image', media, alt: 'Imagem', caption: '' });
const heading = { blockType: 'heading', text: 'Título', level: 'h2' };
const digest = 'a'.repeat(64);
const result = (...rows) => ({ rowCount: rows.length, rows });
function client(...results) {
  const calls = [];
  return { calls, async query(sql, values) { calls.push({ sql, values }); assert.ok(results.length); return results.shift(); } };
}

test('catálogo editorial preserva paginação e rejeita linhas ou cursores divergentes', async () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({ id: i + 2, title: 'Título', alt: 'Imagem' }));
  const db = client(result(...rows));
  assert.deepEqual(await readEligibleMedia(db, 7, 1), { docs: rows.slice(0, 20), next: 21 });
  assert.deepEqual(db.calls[0].values, [1, 7]);
  assert.match(db.calls[0].sql, /LIMIT 21 FOR SHARE/);
  assert.deepEqual(await readEligibleMedia(client(result()), 7, 0), { docs: [], next: null });
  for (const invalid of [result(null), result({ ...rows[0], id: 1 }), result(rows[0], rows[0]),
    result({ ...rows[0], alt: null }), { rowCount: 2, rows: [rows[0]] }]) {
    await assert.rejects(readEligibleMedia(client(invalid), 7, 1), { message: 'Catálogo editorial incompatível.' });
  }
});

test('referências editoriais exigem IDs exatos e preservam propriedade e locks', async () => {
  const structure = { body: [image(5), image(5)], categories: [9, 2] };
  const db = client(result({ id: 2 }, { id: 9 }), result({ id: 5 }));
  assert.equal(await referencesAllowed(db, 7, structure), true);
  assert.deepEqual(db.calls.map(({ values }) => values), [[[9, 2], 7], [[5], 7]]);
  for (const { sql } of db.calls) assert.match(sql, /owner_id = \$2[\s\S]*FOR SHARE/);
  for (const invalid of [result({ id: 2 }, { id: 2 }), result({ id: 2 }, { id: 10 }), result({ id: 2 }, null),
    { rowCount: 2, rows: [{ id: 2 }] }]) {
    const broken = client(invalid);
    assert.equal(await referencesAllowed(broken, 7, structure), false);
    assert.equal(broken.calls.length, 1);
  }
});

test('publicação exige binário gerenciado, identidade e digest válidos', async () => {
  const structure = { body: [image(5)], categories: [] };
  const db = client(result({ id: 5, sha256: digest }));
  assert.deepEqual(await publicationMedia(db, 7, structure), [{ id: 5, sha256: digest }]);
  assert.match(db.calls[0].sql, /JOIN ntc_security.media_blobs[\s\S]*FOR SHARE OF m/);
  assert.deepEqual(db.calls[0].values, [[5], 7]);
  for (const invalid of [result(), result({ id: 6, sha256: digest }), result({ id: 5, sha256: digest + '\n' }), result({ id: 5, sha256: 1 })]) {
    assert.equal(await publicationMedia(client(invalid), 7, structure), null);
  }
  assert.deepEqual(await publicationMedia(client(), 7, { body: [], categories: [] }), []);
});

test('reparação preserva ordem, posições e revalidação final sem alterar a entrada', async () => {
  const current = { body: [heading, image(5), image(6)], categories: [9, 2] };
  const before = structuredClone(current);
  const db = client(result({ id: 9 }), result(), result({ id: 5 }), result({ id: 5, sha256: digest }),
    result(), result({ id: 9 }), result({ id: 5 }), result({ id: 5, sha256: digest }));
  assert.deepEqual(await repairBlockedReferences(db, 7, current), {
    positions: [3], categoryPositions: [2], structure: { body: [heading, image(5)], categories: [9] },
  });
  assert.deepEqual(current, before);
  const error = new Error('synthetic-query-failure');
  await assert.rejects(repairBlockedReferences({ async query() { throw error; } }, 7, current), (actual) => actual === error);
});
