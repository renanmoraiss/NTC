import assert from 'node:assert/strict';
import test from 'node:test';
import { hasConsistentReadSnapshot } from './native-consistent-read.mts';

const row = (isolation, read_only = 'on') => ({ isolation, read_only });
function client(result) {
  const calls = [];
  return { calls, async query(...args) { calls.push(args); return result; } };
}

test('snapshot SQL aceita apenas repeatable read ou serializable somente leitura', async () => {
  for (const isolation of ['repeatable read', 'serializable']) {
    const db = client({ rowCount: 1, rows: [row(isolation)] });
    assert.equal(await hasConsistentReadSnapshot(db), true);
    assert.deepEqual(db.calls, [["SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS read_only"]]);
  }
});

test('snapshot SQL recusa isolamento, escrita, contagem e linhas inválidas', async () => {
  for (const result of [
    { rowCount: 1, rows: [row('read committed')] },
    { rowCount: 1, rows: [row('read uncommitted')] },
    { rowCount: 1, rows: [row('serializable', 'off')] },
    { rowCount: 1, rows: [row('serializable', true)] },
    { rowCount: null, rows: [row('serializable')] },
    { rowCount: 0, rows: [] }, { rowCount: 1, rows: [] },
    { rowCount: 1, rows: [row('serializable'), row('serializable')] },
    { rowCount: 1, rows: [null] }, { rowCount: 1, rows: [42] },
    { rowCount: 1, rows: [{}] },
  ]) {
    const db = client(result);
    assert.equal(await hasConsistentReadSnapshot(db), false);
    assert.equal(db.calls.length, 1);
  }
});

test('snapshot SQL propaga falhas de consulta sem inventar resultado', async () => {
  const error = new Error('synthetic-query-failure');
  await assert.rejects(hasConsistentReadSnapshot({ async query() { throw error; } }), (actual) => actual === error);
});
