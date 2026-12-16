import assert from 'node:assert/strict';
import test from 'node:test';
import { readFactor, readLockedSession, readMfaSession } from './native-mfa-rows.mts';
const result = (...rows) => ({ rows, rowCount: rows.length });
const client = (response, expected) => ({ query: async (sql, params) => {
  assert.deepEqual(params, expected);
  assert.match(sql, /SELECT/);
  return response;
} });
const session = { id: 42, sid: 'sid', fresh: true };
const now = new Date('2026-01-01T00:00:00Z');
const pending = { account_id: 42, factor_id: 'factor', envelope: 'envelope', attempts: 0, epoch: '1767225600', state: 'pending', enrollment_sid: 'sid', pending_until: now, last_step: null, locked_until: null, pending_valid: true, locked: null };
const active = { ...pending, state: 'active', enrollment_sid: null, pending_until: null, last_step: '58907520', pending_valid: null };
test('sessão sob lock exige identidade exata e indicador booleano', () => {
  assert.deepEqual(readLockedSession(result(session), 42, 'sid'), session);
  assert.equal(readLockedSession(result(), 42, 'sid'), null);
  for (const response of [result({ ...session, id: 43 }), result({ ...session, sid: 'other' }), result({ ...session, fresh: 'true' }), result(session, session), { rows: [session], rowCount: 0 }]) {
    assert.throws(() => readLockedSession(response, 42, 'sid'));
  }
});
test('leitor de fator preserva estados SQL, bigint e null', async () => {
  for (const value of [pending, active, { ...active, attempts: 5, locked_until: now, locked: false }]) {
    assert.deepEqual(await readFactor(client(result(value), [42]), 42), value);
  }
  assert.equal(await readFactor(client(result(), [42]), 42), undefined);
  for (const value of [{ ...pending, account_id: 43 }, { ...pending, epoch: '1e3' }, { ...pending, attempts: -1 }, { ...pending, pending_valid: null }, { ...active, last_step: null }, { ...active, attempts: 5 }, { ...active, locked: false }]) {
    await assert.rejects(readFactor(client(result(value), [42]), 42));
  }
});
test('sessão MFA preserva a distinção entre senha e fator, validade e recência', async () => {
  const password = { email: 'user@example.com', role: 'author', mfa_factor: null, expires_at: now, recent: null };
  const mfa = { ...password, mfa_factor: 'factor', recent: false };
  for (const value of [password, mfa, { ...mfa, recent: true }]) {
    assert.deepEqual(await readMfaSession(client(result(value), [42, 'sid']), session), value);
  }
  assert.equal(await readMfaSession(client(result(), [42, 'sid']), session), undefined);
  for (const value of [{ ...password, recent: true }, { ...mfa, recent: null }, { ...mfa, role: 'unknown' }, { ...mfa, expires_at: new Date(NaN) }]) {
    await assert.rejects(readMfaSession(client(result(value), [42, 'sid']), session));
  }
});
