import assert from 'node:assert/strict';
import test from 'node:test';
import { project, readHistory, reviewInfo, snapshot, pruneDraftVersions } from './native-draft-history.mts';

const author = { id: 7, role: 'author', status: 'active', assurance: 'mfa' };
const editor = { ...author, role: 'editor' };
const row = { id: 12, owner_id: 7, revision: 3, slug: 'pagina', title: 'Atual', kind: 'page', summary: null, review_state: 'submitted', review_round: 1 };
const version = { id: 3, owner_id: 7, slug: 'pagina', kind: 'page', title: 'Atual', latest: true };
const earlier = { ...version, id: 2, title: 'Anterior', latest: false };
const structure = { body: [], categories: [] };
function fixture(rows = [], rowCount = rows.length) {
  const calls = [];
  return { calls, client: { async query(sql, values) { calls.push({ sql, values }); return { rows, rowCount }; } } };
}

test('projeção preserva estrutura, revisão, estado e não expõe proprietário', () => {
  assert.deepEqual(project(row, structure, 3, editor), { id: 12, revision: 3, slug: 'pagina', title: 'Atual', summary: '', kind: 'page', status: 'draft', reviewState: 'submitted', reviewRound: 1, reviewAllowed: true, ...structure });
  assert.equal(project(row, structure).reviewAllowed, false);
  assert.deepEqual(reviewInfo({}), { reviewState: 'editing', reviewRound: 0, reviewAllowed: false });
  assert.equal(reviewInfo(row, author).reviewAllowed, false);
  assert.throws(() => project(row, structure, 0), /Revisão/);
});

test('histórico limitado mantém lock, ordem e projeção mínima', async () => {
  const f = fixture([version, earlier]);
  assert.deepEqual(await readHistory(f.client, row, editor), { id: 12, revision: 3, reviewState: 'submitted', reviewRound: 1, reviewAllowed: true, versions: [{ revision: 3, title: 'Atual' }, { revision: 2, title: 'Anterior' }] });
  assert.match(f.calls[0].sql, /ORDER BY id DESC LIMIT 10 FOR SHARE/);
  assert.deepEqual(f.calls[0].values, [12]);
});

test('histórico recusa cardinalidade, revisão ou identidade divergente', async () => {
  for (const rows of [[], Array(11).fill(version), [null], [{ ...version, id: 2 }], [{ ...version, latest: false }], [version, { ...earlier, owner_id: 8 }], [version, { ...earlier, slug: 'outro' }], [version, { ...earlier, kind: 'post' }], [version, { ...earlier, latest: true }], [version, { ...earlier, title: '' }]]) await assert.rejects(readHistory(fixture(rows).client, row), /Histórico/);
  await assert.rejects(readHistory(fixture([version], 2).client, row), /Histórico/);
});

test('snapshot copia somente rascunho e exige revisão confirmada', async () => {
  const f = fixture([{ id: 4 }]);
  assert.equal(await snapshot(f.client, 12), 4);
  assert.deepEqual(f.calls[0].values, [12]);
  assert.match(f.calls[0].sql, /FROM public.entries WHERE id = \$1 AND _status = 'draft' RETURNING id/);
  for (const [rows, count] of [[[], 0], [[{ id: 4 }], 0], [[{ id: '4' }], 1], [[{ id: 0 }], 1], [[{ id: 4 }, { id: 5 }], 1]]) await assert.rejects(snapshot(fixture(rows, count).client, 12), /Versão/);
});

test('poda preserva versões ativas, revisões, recibos e retiradas', async () => {
  const f = fixture();
  await pruneDraftVersions(f.client, 12);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0].values, [12]);
  for (const part of ['ORDER BY id DESC OFFSET 10', 'h.revision, h.review_revision, h.published_revision', 'r.approved_revision, r.published_revision', 'w.reopened_revision']) assert.ok(f.calls[0].sql.includes(part));
  assert.equal((f.calls[0].sql.match(/AND NOT EXISTS/g) ?? []).length, 3);
});

test('falha SQL não é ocultada nem repetida pelo serviço de histórico', async () => {
  let calls = 0;
  const client = { async query() { calls++; throw new Error('SQL failed'); } };
  for (const work of [() => readHistory(client, row), () => snapshot(client, 12), () => pruneDraftVersions(client, 12)]) await assert.rejects(work(), /SQL failed/);
  assert.equal(calls, 3);
});
