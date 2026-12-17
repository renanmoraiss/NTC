import assert from 'node:assert/strict';
import test from 'node:test';
import { createSecretKey, randomUUID } from 'node:crypto';
import { bindNativeFactorLock, createNativeTotpAdapter } from './native-totp-enrollment.mts';

const context = { key: createSecretKey(Buffer.alloc(32, 7)), keyId: 'test', scope: randomUUID() };
const expiry = new Date('2026-01-01T00:05:00Z');
const session = { id: 42, sid: 'fixture', fresh: true };

test('bound lock preserves payload, token, callback, result and failure', async () => {
  const payload = {};
  const client = {};
  const work = async (actual, locked) => {
    assert.equal(actual, client);
    assert.equal(locked, session);
    return 7;
  };
  const lock = bindNativeFactorLock(async (instance, token, callback) => {
    assert.equal(instance, payload);
    assert.equal(token, 'token');
    assert.equal(callback, work);
    return callback(client, session);
  }, payload);
  assert.equal(await lock('token', work), 7);
  const failure = new Error('lock failure');
  const denied = bindNativeFactorLock(async () => { throw failure; }, payload);
  await assert.rejects(denied('token', async () => assert.fail()), (error) => error === failure);
});

test('typed enrollment invokes the real service with the bound payload and completion', async () => {
  const payload = {};
  const calls = [];
  let plaintext;
  const client = {
    async query(sql, values) {
      calls.push(sql.split(' ')[0]);
      if (sql.startsWith('SELECT')) return { rows: [], rowCount: 0 };
      assert.equal(values[0], session.id);
      assert.equal(values[3], session.sid);
      assert.deepEqual(plaintext, Buffer.alloc(20));
      return { rows: [{ pending_until: expiry }], rowCount: 1 };
    },
  };
  const create = createNativeTotpAdapter(async (instance, token, work) => {
    assert.equal(instance, payload);
    assert.equal(token, 'token');
    calls.push('lock');
    const result = await work(client, session);
    calls.push('commit');
    return result;
  }, {
    nativeTotpUri(seed, id) {
      assert.equal(id, session.id);
      plaintext = seed;
      return 'fixture-uri';
    },
    matchNativeTotpStep: () => assert.fail('not a verification'),
  });
  const service = create(payload, context, {
    enroll(actual, locked) {
      assert.equal(actual, client);
      assert.equal(locked, session);
      calls.push('enroll');
    },
  });
  assert.deepEqual(await service.begin('token'), { uri: 'fixture-uri', expiresAt: expiry.toISOString() });
  assert.deepEqual(calls, ['lock', 'SELECT', 'INSERT', 'enroll', 'commit']);
});

test('stale session or failed lock never issues an enrollment URI', async () => {
  const profile = { nativeTotpUri: () => assert.fail(), matchNativeTotpStep: () => assert.fail() };
  const stale = createNativeTotpAdapter(async (_payload, _token, work) => work({}, { ...session, fresh: false }), profile);
  assert.equal(await stale({}, context).begin('token'), null);
  const failure = new Error('commit not confirmed');
  const denied = createNativeTotpAdapter(async () => { throw failure; }, profile);
  await assert.rejects(denied({}, context).begin('token'), (error) => error === failure);
});
