import assert from 'node:assert/strict';
import { createSecretKey, randomBytes, randomUUID, webcrypto } from 'node:crypto';
import test from 'node:test';
import { recoveryDigest, generateRecoveryBatch } from './native-recovery.mts';
import { auditSecurity, securityEvent, insertSecurityEvent } from './native-security-events.mts';
import { generateNativeTotpSeed, openNativeTotpSeed, sealNativeTotpSeed } from './native-totp-envelope.mts';
import { accountScope, admitNativeHttp, accountLimit, originLimit } from './native-admission.mts';

const key = createSecretKey(randomBytes(32));
const context = { key, keyId: 'fixture', scope: randomUUID(), accountId: 1, factorId: randomUUID() };
const result = (...rows) => ({ rowCount: rows.length, rows });

test('contratos de recuperação e auditoria preservam digest, parâmetros e rejeição', async () => {
  const batch = generateRecoveryBatch(context.factorId);
  assert.equal(batch.length, 8);
  assert.equal(new Set(batch.map(({ digest }) => digest)).size, 8);
  for (const { code, digest } of batch) {
    assert.match(code, /^[0-9a-f]{32}$/);
    assert.equal(recoveryDigest(context.factorId, code), digest);
    assert.notEqual(recoveryDigest(randomUUID(), code), digest);
    assert.equal(recoveryDigest(context.factorId, code + '\n'), null);
  }
  const calls = [];
  await auditSecurity({ async query(...args) { calls.push(args); return result({}); } }, 'recover', 'accepted', 1, 2);
  assert.equal(calls[0][0], insertSecurityEvent);
  assert.deepEqual(calls[0][1].slice(1), ['recover', 'accepted', 1, 2]);
  for (const args of [['unknown', 'accepted'], ['login', 'unknown'], ['login', 'accepted', '1']])
    assert.throws(() => securityEvent(...args), /Evento de segurança inválido/);
  await assert.rejects(auditSecurity({ async query() { return result(); } }, 'login', 'accepted'), /Auditoria não confirmada/);
});

test('envelope TOTP mantém vínculo de contexto e interoperabilidade AES-GCM', async () => {
  const seed = generateNativeTotpSeed();
  const envelope = sealNativeTotpSeed(seed, context);
  assert.deepEqual(openNativeTotpSeed(envelope, context), seed);
  const [, , nonce, ciphertext, tag] = envelope.split('.');
  const aad = Buffer.from(JSON.stringify(['ntc:totp-seed', 'v1', context.keyId, context.scope, context.accountId, context.factorId]));
  const raw = key.export();
  const webKey = await webcrypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  raw.fill(0);
  const data = Buffer.concat([Buffer.from(ciphertext, 'base64url'), Buffer.from(tag, 'base64url')]);
  const plain = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(nonce, 'base64url'), additionalData: aad, tagLength: 128 }, webKey, data);
  assert.deepEqual(Buffer.from(plain), seed);
  assert.throws(() => openNativeTotpSeed(envelope, { ...context, factorId: randomUUID() }), /Envelope de fator inválido/);
  assert.throws(() => openNativeTotpSeed(envelope + '\n', context), /Envelope de fator inválido/);
});

function fixture({ time = result({ window_id: '123' }), origin = result({ hits: originLimit }),
  account = result({ hits: accountLimit }), commitFailure = false, rollbackFailure = false } = {}) {
  const calls = [];
  const releases = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('clock_timestamp')) return time;
      if (sql.includes('INSERT INTO ntc_security.admission')) return params[0] === 'loopback' ? origin : account;
      if (sql === insertSecurityEvent) return { rowCount: 1, rows: [] };
      if (sql === 'COMMIT' && commitFailure) throw new Error('commit');
      if (sql === 'ROLLBACK' && rollbackFailure) throw new Error('rollback');
      return result();
    },
    release(discard) { releases.push(discard); },
  };
  return { calls, releases, payload: { db: { pool: { async connect() { return client; } } } } };
}

test('admissão mantém limites, escopo pseudonimizado, auditoria e transação', async () => {
  const email = ' PROBE@example.invalid ';
  const db = fixture();
  assert.equal(await admitNativeHttp(db.payload, key, email), true);
  assert.equal(accountScope(key, email), accountScope(key, 'probe@example.invalid'));
  const claims = db.calls.filter(({ sql }) => sql.includes('INSERT INTO ntc_security.admission'));
  assert.deepEqual(claims.map(({ params }) => params), [['loopback', '123', originLimit], [accountScope(key, email), '123', accountLimit]]);
  assert.deepEqual(db.calls.filter(({ sql }) => sql === insertSecurityEvent).map(({ params }) => params.slice(1)),
    [['limit.origin', 'accepted', null, null], ['limit.account', 'accepted', null, null]]);
  assert.equal(db.calls.at(-1).sql, 'COMMIT');
  assert.deepEqual(db.releases, [false]);
  const denied = fixture({ origin: result() });
  assert.equal(await admitNativeHttp(denied.payload, key, email), false);
  assert.equal(denied.calls.filter(({ sql }) => sql.includes('INSERT INTO ntc_security.admission')).length, 1);
});

test('admissão recusa linhas inválidas e mantém descarte em commit ou rollback incerto', async () => {
  for (const options of [{ time: result({ window_id: '1.5' }) }, { origin: result({ hits: '1' }) }, { origin: result({ hits: originLimit + 1 }) }]) {
    const db = fixture(options);
    await assert.rejects(admitNativeHttp(db.payload, key), /admissão inválido/);
    assert.equal(db.calls.at(-1).sql, 'ROLLBACK');
    assert.deepEqual(db.releases, [false]);
  }
  const uncertain = fixture({ commitFailure: true });
  await assert.rejects(admitNativeHttp(uncertain.payload, key), /Admissão não confirmada/);
  assert.equal(uncertain.calls.at(-1).sql, 'COMMIT');
  assert.deepEqual(uncertain.releases, [true]);
  const rollback = fixture({ time: result(), rollbackFailure: true });
  await assert.rejects(admitNativeHttp(rollback.payload, key), /Rollback de admissão não confirmado/);
  assert.deepEqual(rollback.releases, [true]);
});
