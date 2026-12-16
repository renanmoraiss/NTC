import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeSessionQueue, runNativeSessionTransaction } from './native-session-execution.mts';

function fixture(fail = []) {
  const calls = [];
  const client = {
    async query(sql) {
      calls.push(sql);
      if (fail.includes(sql)) throw new Error('simulated failure');
      return { rows: [], rowCount: null };
    },
    release(discard) { calls.push(['release', discard]); },
  };
  return { calls, client, pool: { async connect() { calls.push('connect'); return client; } } };
}
const start = ['connect', 'BEGIN ISOLATION LEVEL READ COMMITTED', "SET LOCAL lock_timeout = '5s'", "SET LOCAL statement_timeout = '10s'"];

test('resultado somente após commit no mesmo cliente e liberação normal', async () => {
  const f = fixture();
  const result = await runNativeSessionTransaction(f.pool, async (client) => {
    assert.equal(client, f.client);
    await client.query('work');
    return { ok: true };
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(f.calls, [...start, 'work', 'COMMIT', ['release', false]]);
});

test('erro do callback preservado após rollback; não confirma nem repete', async () => {
  const f = fixture();
  const error = new Error('denied');
  await assert.rejects(runNativeSessionTransaction(f.pool, async () => { throw error; }), (actual) => actual === error);
  assert.deepEqual(f.calls, [...start, 'ROLLBACK', ['release', false]]);
});

test('commit incerto descarta cliente sem rollback ou retry', async () => {
  const f = fixture(['COMMIT']);
  await assert.rejects(runNativeSessionTransaction(f.pool, async () => true), /commit de fator não confirmado/);
  assert.deepEqual(f.calls, [...start, 'COMMIT', ['release', true]]);
});

test('rollback incerto descarta cliente e falha de configuração não chama trabalho', async () => {
  const f = fixture(["SET LOCAL lock_timeout = '5s'", 'ROLLBACK']);
  let invoked = false;
  await assert.rejects(runNativeSessionTransaction(f.pool, async () => { invoked = true; }), /Rollback de fator não confirmado/);
  assert.equal(invoked, false);
  assert.deepEqual(f.calls, [...start.slice(0, 3), 'ROLLBACK', ['release', true]]);
});

test('fila serializa por instância, recupera falha e não bloqueia outra instância', async () => {
  const serial = createNativeSessionQueue();
  const a = {}, b = {};
  const calls = [];
  let finish;
  const gate = new Promise((resolve) => { finish = resolve; });
  const first = serial(a, async () => { calls.push('a1'); await gate; throw new Error('denied'); });
  const rejected = assert.rejects(first, /denied/);
  const second = serial(a, async () => { calls.push('a2'); return 2; });
  const other = await serial(b, async () => { calls.push('b1'); return 3; });
  assert.equal(other, 3);
  assert.deepEqual(calls, ['a1', 'b1']);
  finish();
  await rejected;
  assert.equal(await second, 2);
  assert.equal(await serial(a, async () => 4), 4);
  assert.deepEqual(calls, ['a1', 'b1', 'a2']);
});
