import assert from 'node:assert/strict';
import test from 'node:test';
import { createHistoricalProjectionReader } from './native-import-projection-core.mts';

const limits = { blockLimit: 48, runLimit: 8, itemLimit: 8 };
const base = { id: 42, owner: 7, _status: 'draft', publicationDate: null, title: 'Origem histórica' };
const revision = { id: 12, latest: true, status: 'draft', same_timestamps: true };
const blocked = reason => ({ classification: 'blocked', reason, authorized: false });
function fixture(options = {}) {
  const calls = [];
  const projections = [];
  const client = { async query(sql, values) {
    calls.push({ sql, values });
    let rows;
    if (sql.includes('current_setting')) rows = options.consistent === false ? [{ isolation: 'read committed', read_only: 'off' }] : [{ isolation: 'repeatable read', read_only: 'on' }];
    else if (sql.includes('SELECT v.id, v.latest')) {
      assert.deepEqual(values, [42]);
      rows = options.revisions ?? [revision];
      return { rows, rowCount: options.revisionCount ?? rows.length };
    } else if (sql.includes('FROM public._entries_v WHERE')) {
      assert.deepEqual(values, [12, 42]);
      rows = options.snapshot ?? [base];
    } else if (sql.includes('FROM public.entries WHERE')) {
      assert.deepEqual(values, [42]);
      rows = options.base ?? [base];
    } else if (/FROM public\.(?:_entries_v|entries)_(?:blocks_(?:paragraph|heading|list|image)|rels)\b/.test(sql)) rows = [];
    else assert.fail('Unexpected SQL: ' + sql);
    return { rowCount: rows.length, rows: structuredClone(rows) };
  } };
  const reader = createHistoricalProjectionReader(limits, doc => {
    projections.push(doc);
    if (options.projectionError) throw options.projectionError;
    return { ...doc };
  });
  return { calls, projections, read: id => reader.readImportedEntry(client, id), inspect: id => reader.inspectImportedRevisionPair(client, id) };
}

test('leitura histórica valida o snapshot e preserva a projeção bruta', async () => {
  const f = fixture();
  const docs = await f.read(42);
  assert.deepEqual(docs, [{ ...base, body: [], categories: [] }]);
  assert.deepEqual(f.projections, docs);
  assert.match(f.calls[0].sql, /current_setting/);
});
test('ID inválido ou transação inadequada não permite leitura histórica', async () => {
  const f = fixture();
  for (const id of [0, -1, 1.5, '42', 2147483648, null]) {
    await assert.rejects(f.read(id), /Projeção histórica incompatível/);
    await assert.rejects(f.inspect(id), /Projeção histórica incompatível/);
  }
  assert.equal(f.calls.length, 0);
  const unsafe = fixture({ consistent: false });
  await assert.rejects(unsafe.read(42), /Projeção histórica incompatível/);
  await assert.rejects(unsafe.inspect(42), /Projeção histórica incompatível/);
  assert.equal(unsafe.calls.length, 2);
  assert.equal(unsafe.projections.length, 0);
});
test('par histórico equivalente mantém diagnóstico sem autoridade', async () => {
  const f = fixture();
  assert.deepEqual(await f.inspect(42), { classification: 'revision-pair-matched', revision: 12, authorized: false });
  assert.equal(f.projections.length, 4);
  assert.equal(f.calls.filter(c => c.sql.includes('current_setting')).length, 1);
});
test('ausência, múltiplas versões e linhas incompatíveis bloqueiam a comparação', async () => {
  for (const [options, reason] of [
    [{ base: [] }, 'entry-missing'], [{ base: [{ ...base, _status: 'published' }] }, 'not-draft'],
    [{ revisions: [] }, 'snapshot-missing'], [{ revisions: [revision, revision] }, 'multiple-versions-require-review'],
    [{ revisions: [null] }, 'snapshot-state'], [{ revisions: [{ ...revision, id: '12' }] }, 'snapshot-state'],
    [{ revisions: [{ ...revision, latest: false }] }, 'snapshot-state'], [{ revisionCount: 0 }, 'snapshot-state'],
    [{ revisions: [{ ...revision, same_timestamps: false }] }, 'snapshot-timestamp-divergence'],
    [{ revisions: [{ ...revision, same_timestamps: 'true' }] }, 'snapshot-timestamp-divergence'],
  ]) {
    const f = fixture(options);
    assert.deepEqual(await f.inspect(42), blocked(reason));
    assert.ok(!f.calls.some(c => c.sql.includes('FROM public._entries_v WHERE')));
  }
});
test('divergência semântica, snapshot ausente e erro de projeção não são aceitos', async () => {
  for (const snapshot of [[], [{ ...base, title: 'Divergente' }]]) {
    assert.deepEqual(await fixture({ snapshot }).inspect(42), blocked('snapshot-content-divergence'));
  }
  const failure = new Error('synthetic normalizer failure');
  const f = fixture({ projectionError: failure });
  await assert.rejects(f.inspect(42), err => err === failure);
  assert.ok(!f.calls.some(c => c.sql.includes('SELECT v.id, v.latest')));
});
