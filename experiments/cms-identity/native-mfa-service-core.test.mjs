import assert from 'node:assert/strict';
import test from 'node:test';
import { createSecretKey, randomUUID } from 'node:crypto';
import { createNativeMfaServiceCore } from './native-mfa-service-core.mts';
import { recoveryDigest } from './native-recovery.mts';
import { sealNativeTotpSeed } from './native-totp-envelope.mts';

const context = { key: createSecretKey(Buffer.alloc(32, 7)), keyId: 'test', scope: randomUUID() };
const session = { id: 42, sid: 'old', fresh: true };
const factorId = randomUUID();
const active = { account_id: 42, factor_id: factorId, envelope: sealNativeTotpSeed(Buffer.alloc(20, 8), { ...context, accountId: 42, factorId }), attempts: 0, epoch: '1767225600', state: 'active', enrollment_sid: null, pending_until: null, last_step: '58907519', locked_until: null, pending_valid: null, locked: null };
const password = { email: 'user@example.com', role: 'author', mfa_factor: null, expires_at: new Date(Date.now() + 120000), recent: null };
const mfa = { ...password, mfa_factor: factorId, recent: true };
const code = '1'.repeat(32);
function fixture(options = {}) {
  const calls = [];
  const client = { async query(sql, params) {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT u.email')) return { rows: [options.row ?? password], rowCount: 1 };
    if (sql.startsWith('SELECT *')) return { rows: [options.factor ?? active], rowCount: 1 };
    if (sql.startsWith('DELETE FROM public.ntc_native_recovery') && sql.includes('digest =')) return { rows: [], rowCount: options.consumed ?? 1 };
    if (sql.startsWith('UPDATE public.users_sessions SET id')) return { rows: [], rowCount: options.rotated ?? 1 };
    if (sql.startsWith('DELETE FROM public.users_sessions') && sql.includes('id <>')) return { rows: [], rowCount: 3 };
    return { rows: [], rowCount: 1 };
  }, release() {} };
  const lock = async (token, work) => { assert.equal(token, 'token'); return work(client, options.session ?? session); };
  const profile = { nativeTotpUri: () => 'test-uri', matchNativeTotpStep: () => 58907520 };
  const signer = (id, email, sid) => {
    calls.push({ sql: 'prepare signer', params: [id, email, sid] });
    return { tokenExpiration: options.cap ?? 60, async sign(expiration) { calls.push({ sql: 'sign', params: [expiration] }); return options.signedToken ?? 'new-token'; } };
  };
  return { calls, client, service: createNativeMfaServiceCore(lock, profile, signer, context) };
}
const actions = (f) => f.calls.filter(c => c.sql.startsWith('INSERT INTO ntc_security.events')).map(c => c.params.slice(1));

test('recuperação consome digest, reinicia falhas, rotaciona SID e audita na ordem', async () => {
  const f = fixture();
  const result = await f.service.recover('token', code);
  assert.equal(result.token, 'new-token');
  assert.equal(result.tokenExpiration, 60);
  assert.notEqual(result.sid, 'old');
  assert.deepEqual(f.calls[2].params, [factorId, recoveryDigest(factorId, code)]);
  assert.match(f.calls[3].sql, /SET attempts = 0/);
  assert.deepEqual(f.calls[5].params, [42, 'old', result.sid, factorId]);
  assert.deepEqual(f.calls[6].params, [42, password.email, result.sid]);
  assert.deepEqual(f.calls[7], { sql: 'sign', params: [60] });
  assert.deepEqual(actions(f), [['recover', 'accepted', 42, 42]]);
});

test('recuperação inválida ou já consumida registra falha sem emitir token', async () => {
  for (const [input, consumed] of [['bad', 1], [code, 0]]) {
    const f = fixture({ consumed });
    assert.equal(await f.service.recover('token', input), false);
    assert.ok(f.calls.some(c => c.sql.includes('SET attempts = $2')));
    assert.ok(!f.calls.some(c => c.sql === 'sign'));
    assert.deepEqual(actions(f), [['recover', 'denied', 42, 42]]);
  }
  const stale = fixture({ session: { ...session, fresh: false } });
  assert.equal(await stale.service.recover('token', code), false);
  assert.equal(stale.calls.length, 0);
});

test('rotação respeita expiração anterior e falha de gravação não assina', async () => {
  const short = fixture({ row: { ...password, expires_at: new Date(Date.now() + 10000) }, cap: 3600 });
  const result = await short.service.recover('token', code);
  assert.ok(result.tokenExpiration >= 1 && result.tokenExpiration <= 9);
  const expired = fixture({ row: { ...password, expires_at: new Date(Date.now() - 1000) } });
  await assert.rejects(expired.service.recover('token', code), /Sessão expirada/);
  assert.ok(!expired.calls.some(c => c.sql === 'sign'));
  const failed = fixture({ rotated: 0 });
  await assert.rejects(failed.service.recover('token', code), /Rotação/);
  assert.ok(!failed.calls.some(c => c.sql === 'prepare signer'));
});

test('autorização exige fator vinculado e papel permitido, executa trabalho sob o lock', async () => {
  const f = fixture({ row: mfa });
  const result = await f.service.authorize('token', 'draft.update', { ownerId: 42 }, (client, actor, locked) => {
    assert.equal(client, f.client);
    assert.deepEqual(actor, { id: 42, role: 'author', status: 'active', assurance: 'mfa' });
    assert.deepEqual(locked, session);
    assert.match(f.calls.at(-1).sql, /SET mfa_seen/);
    return { updated: true };
  });
  assert.deepEqual(result, { updated: true });
  assert.deepEqual(actions(f), [['authorize', 'accepted', 42, 42]]);
  for (const [row, resource] of [[mfa, { ownerId: 43 }], [{ ...mfa, mfa_factor: 'other' }, { ownerId: 42 }], [password, { ownerId: 42 }]]) {
    const denied = fixture({ row });
    assert.equal(await denied.service.authorize('token', 'draft.update', resource, () => assert.fail('denied callback')), false);
    assert.ok(!denied.calls.some(c => c.sql.includes('SET mfa_seen')));
    assert.deepEqual(actions(denied), [['authorize', 'denied', 42, 42]]);
  }
});

test('sessão sem recência é removida e revogação preserva SID corrente', async () => {
  const stale = fixture({ row: { ...mfa, recent: false } });
  assert.equal(await stale.service.authorize('token', 'admin.access'), false);
  assert.deepEqual(stale.calls[2].params, [42, 'old']);
  assert.match(stale.calls[2].sql, /DELETE FROM public.users_sessions WHERE _parent_id = \$1 AND id = \$2/);
  assert.deepEqual(actions(stale), [['authorize', 'denied', 42, 42]]);
  const f = fixture({ row: mfa });
  assert.deepEqual(await f.service.revokeOthers('token'), { revoked: 3 });
  assert.deepEqual(f.calls[3].params, [42, 'old']);
  assert.deepEqual(actions(f), [['revoke-others', 'accepted', 42, 42], ['authorize', 'accepted', 42, 42]]);
});

test('regeneração consome passo, substitui digests e revoga outras sessões após rotação', async () => {
  const f = fixture();
  const result = await f.service.regenerate('token', 'valid');
  assert.equal(result.recoveryCodes.length, 8);
  assert.equal(result.token, 'new-token');
  assert.match(f.calls[2].sql, /last_step < \$2/);
  assert.deepEqual(f.calls.at(-1).params, [42, result.sid]);
  assert.match(f.calls.at(-1).sql, /id <> \$2/);
  assert.deepEqual(actions(f), [['regenerate', 'accepted', 42, 42]]);
});

test('invalid signer expiry or token prevents successful MFA issuance and acceptance audit', async () => {
  for (const cap of [NaN, Infinity, 0, 1.5, '60']) {
    const f = fixture({ cap });
    await assert.rejects(f.service.recover('token', code), /Validade do assinante/);
    assert.ok(!f.calls.some(c => c.sql === 'sign'));
    assert.deepEqual(actions(f), []);
  }
  const malformed = fixture({ signedToken: '' });
  await assert.rejects(malformed.service.recover('token', code), /Token MFA inválido/);
  assert.deepEqual(actions(malformed), []);
});
