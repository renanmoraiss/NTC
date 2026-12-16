import assert from 'node:assert/strict';
import test from 'node:test';
import { recoveryDigest } from './native-recovery.mts';
import { replaceRecovery, consumeRecovery, rotateSessionRow, removeMfaSession, touchMfaSession, revokeOtherSessions } from './native-mfa-session-writes.mts';

function fixture(counts = [], failAt = -1) {
  const calls = [];
  const client = { async query(sql, params) {
    calls.push({ sql, params });
    if (calls.length === failAt) throw new Error('falha SQL simulada');
    return { rows: [], rowCount: counts[calls.length - 1] ?? 1 };
  } };
  return { client, calls };
}

test('substituição de recuperação grava oito digests, nunca códigos em claro', async () => {
  const f = fixture();
  const codes = await replaceRecovery(f.client, 'factor');
  assert.equal(new Set(codes).size, 8);
  assert.equal(f.calls.length, 9);
  assert.deepEqual(f.calls[0], { sql: 'DELETE FROM public.ntc_native_recovery WHERE factor_id = $1', params: ['factor'] });
  for (const [i, code] of codes.entries()) {
    assert.match(code, /^[0-9a-f]{32}$/);
    assert.deepEqual(f.calls[i + 1].params, ['factor', recoveryDigest('factor', code)]);
    assert.match(f.calls[i + 1].sql, /^INSERT INTO/);
    assert.notEqual(f.calls[i + 1].params[1], code);
  }
  const failing = fixture([], 3);
  await assert.rejects(replaceRecovery(failing.client, 'factor'), /falha SQL simulada/);
  assert.equal(failing.calls.length, 3);
});

test('consumo de recuperação exige exatamente uma linha e vinculação ao fator', async () => {
  for (const count of [0, 1, 2]) {
    const f = fixture([count]);
    assert.equal(await consumeRecovery(f.client, 'factor', 'digest'), count === 1);
    assert.deepEqual(f.calls[0].params, ['factor', 'digest']);
    assert.match(f.calls[0].sql, /factor_id = \$1 AND digest = \$2/);
  }
});

test('rotação mantém sessão de origem, fator e prazo sem estender expiração', async () => {
  const f = fixture();
  await rotateSessionRow(f.client, 42, 'old', 'new', 'factor');
  assert.deepEqual(f.calls[0].params, [42, 'old', 'new', 'factor']);
  assert.match(f.calls[0].sql, /mfa_factor IS NULL/);
  assert.match(f.calls[0].sql, /expires_at > clock_timestamp\(\)/);
  assert.match(f.calls[0].sql, /interval '5 minutes'/);
  assert.doesNotMatch(f.calls[0].sql, /expires_at\s*=/);
  await assert.rejects(rotateSessionRow(fixture([0]).client, 42, 'old', 'new', 'factor'), /Rotação/);
});

test('atividade, remoção e revogação preservam escopo de conta e SID', async () => {
  const f = fixture([1, 0, 4]);
  await touchMfaSession(f.client, 42, 'sid');
  await removeMfaSession(f.client, 42, 'sid');
  assert.equal(await revokeOtherSessions(f.client, 42, 'sid'), 4);
  assert.deepEqual(f.calls.map(c => c.params), [[42, 'sid'], [42, 'sid'], [42, 'sid']]);
  assert.match(f.calls[0].sql, /SET mfa_seen = clock_timestamp\(\)/);
  assert.match(f.calls[1].sql, /id = \$2/);
  assert.match(f.calls[2].sql, /id <> \$2/);
  await assert.rejects(touchMfaSession(fixture([0]).client, 42, 'sid'), /Atividade/);
});
