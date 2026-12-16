import assert from 'node:assert/strict';
import test from 'node:test';
import { compareAdoptionDigests } from './native-adoption-digest.mts';

const profile = 'ntc-adoption-jsonb-v1';
const base = { body: [{ blockType: 'heading', level: 'h2', text: 'Ciência' }], categories: [2, 1] };
const scalars = { sourceDate: '2020-01-02T12:00:00-03:00', publicationDate: null, updatedAt: '123.456' };
const a = 'a'.repeat(64);
const b = 'b'.repeat(64);
const row = (digest) => ({ rowCount: 1, rows: [{ digest }] });
function client(...results) {
  const calls = [];
  return { calls, async query(...args) { calls.push(args); assert.ok(results.length); return results.shift(); } };
}
const compare = (db) => compareAdoptionDigests(db, 42, 7, scalars, base, scalars, base);

test('digest SQL conserva perfil, ordem, datas literais e parâmetros', async () => {
  const db = client(row(a), row(a));
  assert.deepEqual(await compare(db), { profile, baseDigest: a, snapshotDigest: a, matches: true });
  const sql = "SELECT encode(sha256(convert_to(($1::jsonb)::text, 'UTF8')), 'hex') AS digest";
  const params = [JSON.stringify({ profile, id: 42, revision: 7, scalars, structure: base })];
  assert.deepEqual(db.calls, [[sql, params], [sql, params]]);
});

test('digest SQL mantém divergência e serializa separadamente cada snapshot', async () => {
  const db = client(row(a), row(b));
  const changed = { ...scalars, sourceDate: '2020-01-02T15:00:00Z' };
  assert.deepEqual(await compareAdoptionDigests(db, 42, 7, scalars, base, changed, base), {
    profile, baseDigest: a, snapshotDigest: b, matches: false,
  });
  assert.equal(JSON.parse(db.calls[1][1][0]).scalars.sourceDate, changed.sourceDate);
  assert.notEqual(db.calls[0][1][0], db.calls[1][1][0]);
});

test('digest SQL rejeita linhas inválidas e não prossegue após erro', async () => {
  for (const invalid of [row(null), row(123), row(a + '\n'), row(a.toUpperCase()), row('a'),
    { rowCount: 0, rows: [] }, { rowCount: 1, rows: [] }, { rowCount: 1, rows: [null] },
    { rowCount: 1, rows: [{ digest: a }, { digest: b }] }]) {
    const db = client(invalid);
    await assert.rejects(compare(db), { message: 'Impressão digital de adoção indisponível.' });
    assert.equal(db.calls.length, 1);
  }
  const db = client(row(a), row('invalid'));
  await assert.rejects(compare(db), { message: 'Impressão digital de adoção indisponível.' });
  assert.equal(db.calls.length, 2);
  const error = new Error('synthetic-query-failure');
  await assert.rejects(compare({ async query() { throw error; } }), (actual) => actual === error);
});
