import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createMfaChallengeToken, verifyMfaChallenge, verifyMfaChallengeWithProvider } from './mfa-verifier.mts';
import { sealTotpSecret } from './totp-envelope.mts';
import { hotp, matchTotpTimeStep } from './totp.mts';

const denied = /^Error: Verificação MFA indisponível\.$/;
function fixture() {
  const context = { accountId: randomUUID(), factorId: randomUUID(), challengeId: randomUUID(), securityVersion: 1n, purpose: 'authentication' };
  const key = Buffer.alloc(32, 2), seed = Buffer.alloc(20, 3), now = 1700000000000;
  const code = hotp(seed, BigInt(now) / 30000n);
  const { token, verifier } = createMfaChallengeToken();
  const envelope = sealTotpSecret(seed, key, { ...context, keyVersion: 1 });
  const factor = { nonce: envelope.nonce, ciphertext: envelope.ciphertext, auth_tag: envelope.authTag, key_version: 1, key_id: randomUUID(), now_ms: String(now) };
  const calls = [], releases = [], faults = new Set();
  const state = { rows: [factor], opens: 0, returned: Buffer.from(seed) };
  const client = { async query(sql, args = []) {
    calls.push({ sql, args: args.map(v => Buffer.isBuffer(v) ? Buffer.from(v) : v) });
    if (faults.has(sql)) throw new Error('private diagnostic');
    if (sql.includes('prepare_mfa_verification')) return { rows: state.rows };
    if (sql === 'COMMIT') return { command: faults.has('tag') ? 'ROLLBACK' : 'COMMIT' };
    return { rows: [] };
  }, release(discard) { releases.push(discard); if (faults.has('release')) throw new Error('private diagnostic'); } };
  const connect = async () => client;
  const deps = { connect, async open(binding, received) {
    state.opens++;
    assert.deepEqual(binding, { accountId: context.accountId, factorId: context.factorId, keyVersion: 1, keyId: factor.key_id });
    assert.ok(Object.isFrozen(binding));
    assert.deepEqual(received, envelope);
    if (faults.has('provider')) throw new Error('private diagnostic');
    return state.returned;
  } };
  return { context, key, seed, code, token, verifier, factor, calls, releases, faults, state, deps,
    legacy: () => verifyMfaChallenge({ connect, getKey: () => key }, context, token, code),
    run: () => verifyMfaChallengeWithProvider(deps, context, token, code),
    consumed: () => calls.some(c => c.sql.includes('consume_mfa_challenge')) };
}

test('provedor recebe vínculo opaco e confirmado; segredo zerado; nenhum token ou código no SQL', async () => {
  const f = fixture();
  assert.equal(await f.run(), true);
  assert.equal(f.state.opens, 1); assert.deepEqual(f.state.returned, Buffer.alloc(20));
  assert.deepEqual(f.releases, [false]); assert.equal(f.calls.at(-1).sql, 'COMMIT');
  const prepare = f.calls.find(c => c.sql.includes('prepare_mfa_verification_keyed'));
  const consume = f.calls.find(c => c.sql.includes('consume_mfa_challenge'));
  assert.deepEqual(prepare.args, consume.args.slice(0, 6)); assert.deepEqual(consume.args[5], f.verifier);
  assert.ok(f.calls.every(c => !c.args.includes(f.token) && !c.args.includes(f.code)));
});
test('compatibilidade com caminho legado e chave original preservada', async () => {
  const f = fixture(); assert.equal(await f.legacy(), true); assert.deepEqual(f.key, Buffer.alloc(32, 2));
  assert.ok(f.calls.some(c => c.sql.includes('prepare_mfa_verification('))); assert.equal(f.state.opens, 0);
});
test('contextos e códigos inválidos são recusados antes da conexão', async () => {
  const f = fixture();
  for (const context of [null, Object.assign([], f.context), { ...f.context, securityVersion: 0n }, { ...f.context, purpose: 'other' }]) {
    await assert.rejects(verifyMfaChallengeWithProvider(f.deps, context, f.token, f.code), denied);
  }
  await assert.rejects(verifyMfaChallengeWithProvider(f.deps, f.context, f.token, 'invalid'), denied);
  assert.deepEqual(f.calls, []);
});
test('linhas ausentes, ambíguas ou campos inválidos nunca chegam ao provedor', async () => {
  for (const patch of [null, {}, { key_id: null }, { key_version: '1' }, { now_ms: 1700000000000 }, { nonce: Buffer.alloc(11) }, { ciphertext: Buffer.alloc(19) }, { auth_tag: Buffer.alloc(15) }]) {
    const f = fixture(); f.state.rows = patch === null ? [] : Object.keys(patch).length === 0 ? [f.factor, f.factor] : [{ ...f.factor, ...patch }];
    await assert.rejects(f.run(), denied); assert.equal(f.state.opens, 0); assert.equal(f.consumed(), false); assert.equal(f.calls.at(-1).sql, 'ROLLBACK');
  }
});
test('falhas de provedor e segredo de tamanho incorreto não consomem desafio', async () => {
  const a = fixture(); a.faults.add('provider'); await assert.rejects(a.run(), denied); assert.equal(a.consumed(), false);
  const b = fixture(); b.state.returned = Buffer.alloc(19, 1); await assert.rejects(b.run(), denied); assert.equal(b.consumed(), false); assert.deepEqual(b.state.returned, Buffer.alloc(19));
});
test('código errado não consome desafio e zera segredo', async () => {
  const f = fixture(); let wrong = '000000';
  while (matchTotpTimeStep(f.seed, wrong, Number(f.factor.now_ms)) !== null) wrong = String(Number(wrong) + 1).padStart(6, '0');
  await assert.rejects(verifyMfaChallengeWithProvider(f.deps, f.context, f.token, wrong), denied);
  assert.equal(f.consumed(), false); assert.deepEqual(f.state.returned, Buffer.alloc(20));
});
for (const fault of ['COMMIT', 'tag', 'release']) {
  test('falha de ' + fault + ' não retorna sucesso nem repete consumo', async () => {
    const f = fixture(); f.faults.add(fault); await assert.rejects(f.run(), denied);
    assert.deepEqual(f.state.returned, Buffer.alloc(20)); assert.equal(f.calls.filter(c => c.sql.includes('consume_mfa_challenge')).length, 1);
    assert.deepEqual(f.releases, [fault !== 'release']);
  });
}
test('rollback não confirmado descarta conexão', async () => {
  const f = fixture(); f.faults.add('provider'); f.faults.add('ROLLBACK'); await assert.rejects(f.run(), denied);
  assert.deepEqual(f.releases, [true]); assert.equal(f.consumed(), false);
});
