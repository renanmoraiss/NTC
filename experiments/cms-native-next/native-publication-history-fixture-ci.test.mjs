import assert from 'node:assert/strict';
import test from 'node:test';
import { createPublicationHistoryFixture } from './native-publication-history-fixture-ci.mts';

function fixture({ sourceCount = 1, restoreFails = false } = {}) {
  const calls = [];
  const pool = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT')) return { rowCount: sourceCount, rows: [{ title: 'Original' }] };
      if (sql.startsWith('INSERT')) return { rowCount: 6, rows: [11, 13, 12, 16, 15, 14].map((id) => ({ id })) };
      if (sql.startsWith('DELETE')) return { rowCount: 6, rows: [] };
      if (restoreFails && values[2] === 'Original') throw Error('restore failure');
      return { rowCount: 1, rows: [] };
    },
  };
  return { calls, run: createPublicationHistoryFixture(pool) };
}

test('history fixture preserves sorting, divergence and cleanup after inspection failure', async () => {
  const { calls, run } = fixture();
  await assert.rejects(run(1, 10, async (ids, diverge) => {
    assert.deepEqual(ids, [16, 15, 14, 13, 12, 11]);
    await diverge();
    ids.pop();
    throw Error('inspection failure');
  }), /inspection failure/);
  assert.match(calls[0].sql, /current_database\(\) = 'ntc_cms_poc'/);
  assert.deepEqual(calls.slice(2).map(({ values }) => values), [
    [1, 10, 'Divergência visual sintética'],
    [1, 10, 'Original'],
    [1, [16, 15, 14, 13, 12, 11]],
  ]);
});

test('ineligible source is rejected before inserting temporary versions', async () => {
  const { calls, run } = fixture({ sourceCount: 0 });
  await assert.rejects(run(1, 10, async () => { throw Error('unexpected inspection'); }));
  assert.equal(calls.length, 1);
});

test('temporary versions are removed even when title restoration fails', async () => {
  const { calls, run } = fixture({ restoreFails: true });
  await assert.rejects(run(1, 10, async () => {}), /restore failure/);
  assert.match(calls.at(-1).sql, /^DELETE/);
});
