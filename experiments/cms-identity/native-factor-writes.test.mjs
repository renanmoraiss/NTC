import assert from 'node:assert/strict';
import test from 'node:test';
import { activateFactor, consumeFactorStep, insertPendingFactor, pendingExpiration, recordFailure, resetFactorFailures } from './native-factor-writes.mts';

const session = { id: 42, sid: 'sid', fresh: true };
const expiry = new Date('2026-01-01T00:05:00Z');
function fixture(rowCount = 1, rows = []) {
  const calls = [];
  return { calls, client: { async query(sql, params) { calls.push({ sql, params }); return { rowCount, rows }; } } };
}

test('contador conserva falhas pendentes, limiar ativo e reinício após bloqueio', async () => {
  for (const [factor, expected] of [
    [{ state: 'pending', attempts: 4, locked_until: null }, [42, 5, false]],
    [{ state: 'active', attempts: 4, locked_until: null }, [42, 5, true]],
    [{ state: 'active', attempts: 5, locked_until: expiry }, [42, 1, false]],
    [{ state: 'active', attempts: 0, locked_until: null }, [42, 1, false]],
  ]) {
    const f = fixture();
    await recordFailure(f.client, 42, factor);
    assert.equal(f.calls.length, 1);
    assert.deepEqual(f.calls[0].params, expected);
    assert.match(f.calls[0].sql, /interval '15 minutes'/);
  }
  await assert.rejects(recordFailure(fixture(0).client, 42, { state: 'active', attempts: 0 }), /Contador/);
});

test('inscrição preserva parâmetros e exige data SQL válida antes de expor resultado', async () => {
  const f = fixture(1, [{ pending_until: expiry }]);
  assert.equal(pendingExpiration(await insertPendingFactor(f.client, session, 'factor', 'envelope')), expiry.toISOString());
  assert.deepEqual(f.calls[0].params, [42, 'factor', 'envelope', 'sid']);
  assert.match(f.calls[0].sql, /interval '5 minutes'/);
  await assert.rejects(insertPendingFactor(fixture(0).client, session, 'factor', 'envelope'), /Inscrição/);
  for (const rows of [[], [null], [{ pending_until: '2026-01-01' }], [{ pending_until: new Date(NaN) }], [{ pending_until: expiry }, { pending_until: expiry }]]) {
    assert.throws(() => pendingExpiration({ rows, rowCount: 1 }), /Inscrição/);
  }
});

test('ativação conserva vinculação à sessão, prazo e recusa quando nenhuma linha muda', async () => {
  const f = fixture();
  assert.equal(await activateFactor(f.client, session, 123), true);
  assert.deepEqual(f.calls[0].params, [42, 123, 'sid']);
  assert.match(f.calls[0].sql, /enrollment_sid = \$3/);
  assert.match(f.calls[0].sql, /pending_until > clock_timestamp\(\)/);
  assert.equal(await activateFactor(fixture(0).client, session, 123), false);
});

test('consumo e recuperação exigem confirmação e preservam a proteção contra replay', async () => {
  const f = fixture();
  await consumeFactorStep(f.client, 42, 123);
  await resetFactorFailures(f.client, 42);
  assert.deepEqual(f.calls.map(x => x.params), [[42, 123], [42]]);
  assert.match(f.calls[0].sql, /last_step < \$2/);
  assert.match(f.calls[1].sql, /attempts = 0, locked_until = NULL/);
  await assert.rejects(consumeFactorStep(fixture(0).client, 42, 123), /Consumo/);
  await assert.rejects(resetFactorFailures(fixture(0).client, 42), /Recuperação/);
});
