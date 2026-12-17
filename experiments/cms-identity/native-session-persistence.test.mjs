import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditNativeSession,
  confirmNativeSessionAbsent,
  confirmsSessionPresence,
  readPersistedNativeSession,
} from './native-session-persistence.mts';

const user = { id: 42, _sid: 'fixture-session' };

test('presence and absence require explicit boolean evidence', () => {
  for (const rows of [[], [null], [{}], [{ present: 0 }], [{ present: 'false' }]]) {
    assert.equal(confirmsSessionPresence({ rows }, true), false);
    assert.equal(confirmsSessionPresence({ rows }, false), false);
  }
  for (const present of [true, false]) {
    assert.equal(confirmsSessionPresence({ rows: [{ present }] }, present), true);
    assert.equal(confirmsSessionPresence({ rows: [{ present }] }, !present), false);
  }
});

test('post-commit presence retains eligibility, expiry and bound session identity', async () => {
  const query = async (sql, values) => {
    assert.equal(
      sql,
      'SELECT EXISTS (SELECT 1 FROM public.users_sessions s JOIN public.users u ' +
        'ON u.id = s._parent_id WHERE u.id = $1 AND s.id = $2 AND s.expires_at > now() ' +
        "AND u.status = 'active' AND u._verified IS TRUE) AS present",
    );
    assert.deepEqual(values, [42, 'fixture-session']);
    return { rows: [{ present: true }] };
  };
  assert.equal(await readPersistedNativeSession(query, user), true);
  assert.equal(await readPersistedNativeSession(async () => ({ rows: [] }), user), false);
});

test('logout confirms physical absence even when account eligibility changes', async () => {
  const query = async (sql, values) => {
    assert.equal(
      sql,
      'SELECT EXISTS (SELECT 1 FROM public.users_sessions ' +
        'WHERE _parent_id = $1 AND id = $2) AS present',
    );
    assert.deepEqual(values, [42, 'fixture-session']);
    return { rows: [{ present: false }] };
  };
  assert.equal(await confirmNativeSessionAbsent(query, 42, user._sid), true);
  assert.equal(await confirmNativeSessionAbsent(async () => ({ rows: [] }), 42, user._sid), false);
});

test('session audit retains the closed event and requires exactly one inserted row', async () => {
  for (const action of ['login', 'logout']) {
    await auditNativeSession(async (event) => {
      assert.match(event[0], /^[a-f0-9-]{36}$/);
      assert.deepEqual(event.slice(1), [action, 'accepted', 42, 42]);
      return { rowCount: 1 };
    }, action, 42);
  }
  for (const rowCount of [0, 2, null]) {
    await assert.rejects(
      auditNativeSession(async () => ({ rowCount }), 'login', 42),
      /Auditoria de sessão não confirmada/,
    );
  }
  await assert.rejects(
    auditNativeSession(async () => assert.fail('invalid event must not be inserted'), 'login', -1),
    /Evento de segurança inválido/,
  );
});

test('query and audit errors propagate without fabricating confirmation', async () => {
  const error = new Error('database failure');
  const fail = async () => { throw error; };
  await assert.rejects(readPersistedNativeSession(fail, user), (actual) => actual === error);
  await assert.rejects(confirmNativeSessionAbsent(fail, 42, user._sid), (actual) => actual === error);
  await assert.rejects(auditNativeSession(fail, 'logout', 42), (actual) => actual === error);
});
