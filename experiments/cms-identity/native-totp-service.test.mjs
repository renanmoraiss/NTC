import assert from 'node:assert/strict';
import test from 'node:test';
import { createSecretKey, randomUUID } from 'node:crypto';
import { createNativeTotpServiceCore } from './native-totp-service.mts';
import { sealNativeTotpSeed } from './native-totp-envelope.mts';

const context = { key: createSecretKey(Buffer.alloc(32, 7)), keyId: 'test', scope: randomUUID() };
const session = { id: 42, sid: 'sid', fresh: true };
const expiry = new Date('2026-01-01T00:05:00Z');
const factorId = randomUUID();
const pending = { account_id: 42, factor_id: factorId, envelope: sealNativeTotpSeed(Buffer.alloc(20, 8), { ...context, accountId: 42, factorId }), attempts: 0, epoch: '1767225600', state: 'pending', enrollment_sid: 'sid', pending_until: expiry, last_step: null, locked_until: null, pending_valid: true, locked: null };
const active = { ...pending, state: 'active', enrollment_sid: null, pending_until: null, last_step: '58907519', pending_valid: null };
function fixture(factor, options = {}) {
  const calls = [];
  const seeds = [];
  const client = { async query(sql, params) {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT')) return { rows: factor ? [factor] : [], rowCount: factor ? 1 : 0 };
    if (sql.startsWith('INSERT')) {
      assert.deepEqual(seeds.at(-1), Buffer.alloc(20));
      return options.insertResult ?? { rows: [{ pending_until: expiry }], rowCount: 1 };
    }
    return { rows: [], rowCount: options.count ?? 1 };
  }, release() {} };
  const lock = async (token, work) => { assert.equal(token, 'token'); return work(client, options.session ?? session); };
  const profile = {
    nativeTotpUri(seed, id) { assert.equal(id, 42); assert.equal(seed.length, 20); seeds.push(seed); return 'test-uri'; },
    matchNativeTotpStep(seed, code, epoch, lastStep) {
      assert.deepEqual(seed, Buffer.alloc(20, 8)); assert.equal(epoch, 1767225600);
      assert.equal(lastStep, factor.last_step === null ? null : Number(factor.last_step));
      seeds.push(seed); if (options.matchError) throw new Error('match failure');
      return code === 'valid' ? 58907520 : null;
    },
  };
  return { calls, seeds, client, service: createNativeTotpServiceCore(lock, profile, context, options.completion) };
}

test('inscrição respeita sessão fresca, bloqueios e limpa a seed', async () => {
  const f = fixture(undefined, { completion: { enroll: (client, s) => { assert.equal(client, f.client); assert.deepEqual(s, session); } } });
  assert.deepEqual(await f.service.begin('token'), { uri: 'test-uri', expiresAt: expiry.toISOString() });
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].params[0], 42);
  assert.equal(f.calls[1].params[3], 'sid');
  assert.deepEqual(f.seeds[0], Buffer.alloc(20));
  const stale = fixture(undefined, { session: { ...session, fresh: false } });
  assert.equal(await stale.service.begin('token'), null);
  assert.equal(stale.calls.length, 0);
  assert.equal(await fixture(pending).service.begin('token'), null);
  assert.equal(await fixture(active).service.begin('token'), null);
  const expired = fixture({ ...pending, pending_valid: false });
  assert.equal((await expired.service.begin('token')).uri, 'test-uri');
  assert.match(expired.calls[1].sql, /^DELETE/);
});

test('ativação exige SID e prazo válidos e executa callback somente após escrita', async () => {
  const f = fixture(pending, { completion: { activate: (client, s, factor) => {
    assert.equal(client, f.client); assert.deepEqual(s, session); assert.deepEqual(factor, pending);
    assert.match(f.calls.at(-1).sql, /SET state = 'active'/); return { activated: true };
  } } });
  assert.deepEqual(await f.service.activate('token', 'valid'), { activated: true });
  assert.deepEqual(f.seeds[0], Buffer.alloc(20));
  for (const factor of [{ ...pending, enrollment_sid: 'other' }, { ...pending, pending_valid: false }, { ...pending, attempts: 5 }, active]) {
    const denied = fixture(factor);
    assert.equal(await denied.service.activate('token', 'valid'), false);
    assert.equal(denied.calls.length, 1);
  }
  assert.equal(await fixture(pending, { count: 0 }).service.activate('token', 'valid'), false);
});

test('falha de código registra contador antes da auditoria e não eleva assurance', async () => {
  const f = fixture(active, { completion: { denied: () => { assert.match(f.calls.at(-1).sql, /SET attempts =/); } } });
  assert.equal(await f.service.prove('token', 'invalid'), false);
  assert.deepEqual(f.calls[1].params, [42, 1, false]);
  assert.deepEqual(f.seeds[0], Buffer.alloc(20));
});

test('prova consome passo antes de callback e recusa fator bloqueado ou ausente', async () => {
  const f = fixture(active, { completion: { prove: () => { assert.match(f.calls.at(-1).sql, /last_step < \$2/); return { verified: true }; } } });
  assert.deepEqual(await f.service.prove('token', 'valid'), { verified: true });
  assert.deepEqual(f.calls[1].params, [42, 58907520]);
  assert.equal(await fixture(undefined).service.prove('token', 'valid'), false);
  const locked = fixture({ ...active, attempts: 5, locked_until: expiry, locked: true });
  assert.equal(await locked.service.prove('token', 'valid'), false);
  assert.equal(locked.calls.length, 1);
  await assert.rejects(fixture(active, { count: 0 }).service.prove('token', 'valid'), /Consumo/);
});

test('recusa do desafio antecede SQL e exceção do perfil limpa seed', async () => {
  const f = fixture(active, { completion: { before: () => false } });
  assert.equal(await f.service.prove('token', 'valid'), false);
  assert.equal(await f.service.activate('token', 'valid'), false);
  assert.equal(await f.service.begin('token'), null);
  assert.equal(f.calls.length, 0);
  const broken = fixture(active, { matchError: true });
  await assert.rejects(broken.service.prove('token', 'valid'), /match failure/);
  assert.deepEqual(broken.seeds[0], Buffer.alloc(20));
  assert.equal(broken.calls.length, 1);
});

test('inscrição exige remoção confirmada e valida o prazo antes da conclusão', async () => {
  const expired = fixture({ ...pending, pending_valid: false }, { count: 0 });
  await assert.rejects(expired.service.begin('token'), /Remoção de inscrição expirada/);
  assert.equal(expired.calls.length, 2);
  assert.equal(expired.seeds.length, 0);
  for (const insertResult of [
    { rows: [], rowCount: 1 },
    { rows: [{ pending_until: 'invalid' }], rowCount: 1 },
    { rows: [{ pending_until: expiry }], rowCount: 0 },
  ]) {
    const f = fixture(undefined, {
      insertResult,
      completion: { enroll: () => assert.fail('unconfirmed enrollment') },
    });
    await assert.rejects(f.service.begin('token'), /Inscrição não confirmada/);
    assert.deepEqual(f.seeds[0], Buffer.alloc(20));
  }
});
