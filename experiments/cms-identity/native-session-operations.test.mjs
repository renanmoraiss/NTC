import assert from 'node:assert/strict';
import test from 'node:test';
import { loginInNativeTransaction, logoutInNativeTransaction } from './native-session-operations.mts';

function fixture({ id = 'tx', before, during, result = { token: 'fixture-token' } } = {}) {
  const calls = [];
  const request = { transactionID: id };
  const guard = async (work) => {
    calls.push('guard');
    return work();
  };
  const createRequest = async (actual) => {
    calls.push(['request', actual]);
    if (before) before(request);
    return request;
  };
  const operation = async (req) => {
    calls.push('operation');
    assert.equal(req, request);
    if (during) during(request);
    return result;
  };
  return { calls, run: (fn) => fn(id, guard, createRequest, operation) };
}

test('both operations use the original request and guard both framework calls', async () => {
  for (const [fn, expected] of [[loginInNativeTransaction, 'fixture-token'], [logoutInNativeTransaction, true]]) {
    const f = fixture({ id: 42 });
    assert.equal(await f.run(fn), expected);
    assert.deepEqual(f.calls, ['guard', ['request', 42], 'guard', 'operation']);
  }
});

test('request transaction mismatch prevents either framework operation', async () => {
  for (const [fn, expected] of [[loginInNativeTransaction, null], [logoutInNativeTransaction, false]]) {
    const f = fixture({ before: (req) => { req.transactionID = 'other'; } });
    assert.equal(await f.run(fn), expected);
    assert.deepEqual(f.calls, ['guard', ['request', 'tx']]);
  }
});

test('transaction replacement during the operation suppresses successful results', async () => {
  for (const [fn, expected] of [[loginInNativeTransaction, null], [logoutInNativeTransaction, false]]) {
    const f = fixture({ during: (req) => { delete req.transactionID; } });
    assert.equal(await f.run(fn), expected);
    assert.deepEqual(f.calls, ['guard', ['request', 'tx'], 'guard', 'operation']);
  }
});

test('preserves missing token and unsuccessful logout semantics', async () => {
  assert.equal(await fixture({ result: {} }).run(loginInNativeTransaction), undefined);
  assert.equal(await fixture({ result: { token: null } }).run(loginInNativeTransaction), null);
  assert.equal(await fixture({ result: false }).run(logoutInNativeTransaction), false);
  assert.equal(await fixture({ result: null }).run(logoutInNativeTransaction), false);
});

test('guard and framework failures propagate without exposing a result', async () => {
  const failure = new Error('transaction lost');
  for (const fn of [loginInNativeTransaction, logoutInNativeTransaction]) {
    await assert.rejects(fn('tx', async () => { throw failure; }, async () => assert.fail(), async () => assert.fail()), (error) => error === failure);
    const f = fixture({ during: () => { throw failure; } });
    await assert.rejects(f.run(fn), (error) => error === failure);
  }
});
