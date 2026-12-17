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
      assert.equal(db.sessions[value]?.db, handle);
      calls.push(['rollback', value]);
    },
  };
  const run = (work) => runPayloadSessionTransaction(db, statements, denied, work);
  return { db, calls, run };
}

test('locks bootstrap before work, using the same handle and read committed isolation', async () => {
  const f = fixture();
  const result = await f.run(async ({ id, execute, guard }) => {
    assert.equal(id, 'tx');
    await execute('work');
    assert.equal(await guard(async () => 'local API result'), 'local API result');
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

test('missing transaction and missing handle never execute statements or roll back an unknown handle', async () => {
  const absent = fixture({ id: null });
  await assert.rejects(absent.run(async () => assert.fail()), /indisponível/);
  assert.equal(absent.calls.length, 1);
  const f = fixture();
  delete f.db.sessions.tx;
  await assert.rejects(f.run(async () => assert.fail()), /ausente/);
  assert.equal(f.calls.length, 1);
});

test('handle replacement prevents further execution, commit and rollback of the replacement', async () => {
  const f = fixture();
  await assert.rejects(f.run(async ({ execute }) => {
    f.db.sessions.tx.db = {};
    await execute('forbidden');
  }), /encerrada/);
  assert.ok(!f.calls.includes('forbidden'));
  assert.equal(f.calls.at(-1), 'bootstrap lock');
  const g = fixture();
  await assert.rejects(g.run(async () => { delete g.db.sessions.tx; }), /alterada/);
  assert.equal(g.calls.at(-1), 'bootstrap lock');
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

test('local API guard refuses operations after ownership loss and results from replaced handles', async () => {
  const before = fixture();
  await assert.rejects(before.run(async ({ guard }) => {
    before.db.sessions.tx.db = {};
    await guard(async () => assert.fail('must not call local API'));
  }), /encerrada/);
  assert.equal(before.calls.at(-1), 'bootstrap lock');
  const during = fixture();
  await assert.rejects(during.run(async ({ guard }) => {
    await guard(async () => {
      during.db.sessions.tx.db = {};
      return 'unconfirmed token';
    });
    assert.fail('must not expose result');
  }), /encerrada/);
  assert.equal(during.calls.at(-1), 'bootstrap lock');
});

test('local API errors preserve rollback of the original connection only', async () => {
  const failure = new Error('local API failed');
  for (const replace of [false, true]) {
    const f = fixture();
    await assert.rejects(f.run(async ({ guard }) => guard(async () => {
      if (replace) f.db.sessions.tx.db = {};
      throw failure;
    })), (error) => error === failure);
    assert.deepEqual(f.calls.at(-1), replace ? 'bootstrap lock' : ['rollback', 'tx']);
  }
});
