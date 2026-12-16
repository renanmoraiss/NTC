import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createMfaChallengeToken,
  mfaChallengeVerifier,
  verifyMfaChallenge,
  verifyMfaChallengeWithProvider,
} from './mfa-verifier.mjs';
import { sealTotpSecret } from './totp-envelope.mts';
import { hotp, matchTotpTimeStep } from './totp.mts';

function fixture() {
  const context = {
    accountId: randomUUID(),
    factorId: randomUUID(),
    challengeId: randomUUID(),
    securityVersion: 1n,
    purpose: 'authentication',
  };
  const key = randomBytes(32);
  const keyId = randomUUID();
  const secret = randomBytes(20);
  const now = 1700000000000;
  const step = BigInt(Math.floor(now / 30000));
  const code = hotp(secret, step);
  const envelope = sealTotpSecret(secret, key, { ...context, keyVersion: 1 });
  const { token, verifier } = createMfaChallengeToken();
  const calls = [];
  const releases = [];
  const faults = new Set();
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values: values.map((v) => (Buffer.isBuffer(v) ? Buffer.from(v) : v)) });
      if (faults.has(sql)) throw new Error('private diagnostic');
      if (sql.includes('prepare_mfa_verification')) {
        const row = {
          ...envelope,
          auth_tag: envelope.authTag,
          key_version: 1,
          key_id: faults.has('key-id') ? null : keyId,
          now_ms: String(now),
        };
        return { rows: verifier.equals(values[5]) ? [row] : [] };
      }
      if (sql === 'COMMIT') return { command: faults.has('tag') ? 'ROLLBACK' : 'COMMIT' };
      return { rows: [] };
    },
    release(discard) {
      releases.push(discard);
      if (faults.has('release')) throw new Error('private diagnostic');
    },
  };
  const dependencies = { connect: async () => client, getKey: () => key };
  let wrongCode = '000000';
  while (matchTotpTimeStep(secret, wrongCode, now) !== null) {
    wrongCode = String(Number(wrongCode) + 1).padStart(6, '0');
  }
  return {
    context,
    token,
    verifier,
    code,
    wrongCode,
    key,
    keyId,
    secret,
    dependencies,
    calls,
    releases,
    faults,
  };
}

test('token aleatório e verificador de domínio separado', () => {
  const a = createMfaChallengeToken();
  const b = createMfaChallengeToken();
  assert.match(a.token, /^[0-9a-f]{64}$/);
  assert.equal(a.verifier.length, 32);
  assert.deepEqual(mfaChallengeVerifier(a.token), a.verifier);
  assert.notEqual(a.token, b.token);
  assert.throws(() => mfaChallengeVerifier('invalid'));
});

test('verificação confirma commit e não envia token nem código ao SQL', async () => {
  const f = fixture();
  assert.equal(await verifyMfaChallenge(f.dependencies, f.context, f.token, f.code), true);
  assert.equal(f.calls.at(-1).sql, 'COMMIT');
  assert.deepEqual(f.releases, [false]);
  const consume = f.calls.find(({ sql }) => sql.includes('consume_mfa_challenge'));
  assert.deepEqual(consume.values[5], f.verifier);
  assert.equal(consume.values.length, 7);
  const prepare = f.calls.find(({ sql }) => sql.includes('prepare_mfa_verification'));
  assert.deepEqual(prepare.values, consume.values.slice(0, 6));
  assert.ok(f.calls.every(({ sql }) => !sql.includes('FROM ntc_identity.totp_factors')));
  assert.ok(f.calls.every(({ values }) => !values.includes(f.token) && !values.includes(f.code)));
  assert.ok(f.key.some((byte) => byte !== 0));
});

for (const mode of ['token', 'code', 'key']) {
  test('nega ' + mode + ' inválido sem consumir', async () => {
    const f = fixture();
    if (mode === 'key') f.dependencies.getKey = () => Buffer.alloc(32);
    const token = mode === 'token' ? createMfaChallengeToken().token : f.token;
    const code = mode === 'code' ? f.wrongCode : f.code;
    await assert.rejects(
      verifyMfaChallenge(f.dependencies, f.context, token, code),
      /^Error: Verificação MFA indisponível\.$/,
    );
    assert.ok(!f.calls.some(({ sql }) => sql.includes('consume_mfa_challenge')));
    assert.equal(f.calls.at(-1).sql, 'ROLLBACK');
    assert.deepEqual(f.releases, [false]);
  });
}

test('falha de commit não retorna sucesso e descarta conexão', async () => {
  const f = fixture();
  f.faults.add('COMMIT');
  await assert.rejects(verifyMfaChallenge(f.dependencies, f.context, f.token, f.code));
  assert.equal(f.calls.at(-1).sql, 'ROLLBACK');
  assert.deepEqual(f.releases, [true]);
});

test('falha de rollback descarta conexão e não propaga diagnóstico', async () => {
  const f = fixture();
  f.faults.add('ROLLBACK');
  await assert.rejects(
    verifyMfaChallenge(f.dependencies, f.context, f.token, f.wrongCode),
    /^Error: Verificação MFA indisponível\.$/,
  );
  assert.deepEqual(f.releases, [true]);
});

test('contexto e código inválidos não abrem conexão', async () => {
  const f = fixture();
  await assert.rejects(
    verifyMfaChallenge(f.dependencies, { ...f.context, securityVersion: 0n }, f.token, f.code),
  );
  await assert.rejects(verifyMfaChallenge(f.dependencies, f.context, f.token, 'invalid'));
  assert.equal(f.calls.length, 0);
});

test('provedor recebe identidade opaca e transfere segredo sem chave bruta', async () => {
  const f = fixture();
  const secret = Buffer.from(f.secret);
  const dependencies = {
    connect: f.dependencies.connect,
    async open(binding, envelope) {
      assert.equal(binding.keyId, f.keyId);
      assert.equal(binding.keyVersion, 1);
      assert.equal(binding.accountId, f.context.accountId);
      assert.equal(binding.factorId, f.context.factorId);
      assert.ok(Object.isFrozen(binding));
      assert.equal(envelope.nonce.length, 12);
      return secret;
    },
  };
  const accepted = await verifyMfaChallengeWithProvider(dependencies, f.context, f.token, f.code);
  assert.equal(accepted, true);
  assert.deepEqual(secret, Buffer.alloc(20));
  assert.ok(f.calls.some(({ sql }) => sql.includes('prepare_mfa_verification_keyed')));
});

for (const fault of ['key-id', 'provider', 'tag', 'release']) {
  test('verificador com provedor recusa falha de ' + fault, async () => {
    const f = fixture();
    f.faults.add(fault);
    const secret = Buffer.from(f.secret);
    let opens = 0;
    const dependencies = {
      connect: f.dependencies.connect,
      async open() {
        opens += 1;
        if (fault === 'provider') throw new Error('private diagnostic');
        return secret;
      },
    };
    await assert.rejects(
      verifyMfaChallengeWithProvider(dependencies, f.context, f.token, f.code),
      /^Error: Verificação MFA indisponível\.$/,
    );
    assert.equal(opens, fault === 'key-id' ? 0 : 1);
    if (fault === 'tag' || fault === 'release') assert.deepEqual(secret, Buffer.alloc(20));
    if (fault === 'tag') assert.deepEqual(f.releases, [true]);
    if (fault === 'key-id' || fault === 'provider') {
      assert.ok(!f.calls.some(({ sql }) => sql.includes('consume_mfa_challenge')));
    }
  });
}
