import assert from 'node:assert/strict';
import test from 'node:test';
import { runPayloadSessionTransaction } from './native-session-transaction-core.mts';

const statements = {
  lockTimeout: 'lock timeout',
  statementTimeout: 'statement timeout',
  bootstrapLock: 'bootstrap lock',
};
const denied = () => new Error('session denied');
function fixture({ marker = [{ consumed: true }], id = 'tx', failCommit = false } = {}) {
  const calls = [];
  const handle = {};
  const db = {
    sessions: { tx: { db: handle } },
    async beginTransaction(options) {
      calls.push(['begin', options]);
      return id;
    },
    async execute({ db: actual, sql }) {
      assert.equal(actual, handle);
      calls.push(sql);
      return { rows: sql === statements.bootstrapLock ? marker : [], rowCount: 1 };
    },
    async commitTransaction(value) {
      calls.push(['commit', value]);
      if (failCommit) throw new Error('commit failed');
    },
    async rollbackTransaction(value) {
      calls.push(['rollback', value]);
    },
  };
  const run = (work) => runPayloadSessionTransaction(db, statements, denied, work);
  return { db, calls, run };
}

test('locks bootstrap before work, using the same handle and read committed isolation', async () => {
  const f = fixture();
  const result = await f.run(async ({ id, execute }) => {
    assert.equal(id, 'tx');
    await execute('work');
    return 'result';
  });
  assert.equal(result, 'result');
  assert.deepEqual(f.calls, [
    ['begin', { isolationLevel: 'read committed' }],
    'lock timeout',
    'statement timeout',
    'bootstrap lock',
    'work',
    ['commit', 'tx'],
  ]);
});

test('missing, malformed or unconsumed bootstrap evidence denies before work', async () => {
  for (const marker of [[], [null], [{ consumed: false }], [{ consumed: 'true' }], [{ consumed: true }, {}]]) {
    const f = fixture({ marker });
    await assert.rejects(f.run(async () => assert.fail('work must not run')), /session denied/);
    assert.deepEqual(f.calls.at(-1), ['rollback', 'tx']);
  }
});

test('missing transaction and missing handle never execute statements', async () => {
  const absent = fixture({ id: null });
  await assert.rejects(absent.run(async () => assert.fail()), /indisponível/);
  assert.equal(absent.calls.length, 1);
  const f = fixture();
  delete f.db.sessions.tx;
  await assert.rejects(f.run(async () => assert.fail()), /ausente/);
  assert.deepEqual(f.calls.at(-1), ['rollback', 'tx']);
  assert.equal(f.calls.length, 2);
});

test('handle replacement prevents further execution and commit', async () => {
  const f = fixture();
  await assert.rejects(f.run(async ({ execute }) => {
    f.db.sessions.tx.db = {};
    await execute('forbidden');
  }), /encerrada/);
  assert.ok(!f.calls.includes('forbidden'));
  assert.deepEqual(f.calls.at(-1), ['rollback', 'tx']);
  const g = fixture();
  await assert.rejects(g.run(async () => { delete g.db.sessions.tx; }), /alterada/);
  assert.deepEqual(g.calls.at(-1), ['rollback', 'tx']);
});

test('work and commit failures preserve rollback behavior without retry', async () => {
  const f = fixture();
  const failure = new Error('work failed');
  await assert.rejects(f.run(async () => { throw failure; }), (error) => error === failure);
  assert.deepEqual(f.calls.at(-1), ['rollback', 'tx']);
  const g = fixture({ failCommit: true });
  await assert.rejects(g.run(async () => 'unconfirmed'), /commit failed/);
  assert.deepEqual(g.calls.slice(-2), [['commit', 'tx'], ['rollback', 'tx']]);
});
