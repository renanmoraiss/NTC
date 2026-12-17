import assert from 'node:assert/strict';
import test from 'node:test';
import { createSecretKey, randomUUID } from 'node:crypto';
import { createNativeMfaAdapter } from './native-mfa-service.mts';
import { sealNativeTotpSeed } from './native-totp-envelope.mts';

const context = { key: createSecretKey(Buffer.alloc(32, 7)), keyId: 'test', scope: randomUUID() };
const factorId = randomUUID();
const active = {
  account_id: 42,
  factor_id: factorId,
  envelope: sealNativeTotpSeed(Buffer.alloc(20, 8), { ...context, accountId: 42, factorId }),
  attempts: 0,
  epoch: '1767225600',
  state: 'active',
  enrollment_sid: null,
  pending_until: null,
  last_step: '58907519',
  locked_until: null,
  pending_valid: null,
  locked: null,
};

function fixture({ cap = 60, rotated = 1, signingError, commitError } = {}) {
  const calls = [];
  const config = { auth: { tokenExpiration: cap } };
  const payload = { config, secret: 'fixture-secret' };
  const row = {
    email: 'fixture@example.test',
    role: 'editor',
    mfa_factor: null,
    expires_at: new Date(Date.now() + 120000),
    recent: null,
  };
  const fields = { fixture: true };
  const client = {
    async query(sql, params) {
      if (sql.startsWith('SELECT u.email')) return { rows: [row], rowCount: 1 };
      if (sql.startsWith('SELECT *')) return { rows: [active], rowCount: 1 };
      if (sql.startsWith('UPDATE public.users_sessions SET id')) {
        calls.push(['rotate', params]);
        return { rows: [], rowCount: rotated };
      }
      if (sql.startsWith('INSERT INTO ntc_security.events')) calls.push(['audit', params.slice(1)]);
      return { rows: [], rowCount: 1 };
    },
  };
  const create = createNativeMfaAdapter(
    async (instance, token, work) => {
      assert.equal(instance, payload);
      assert.equal(token, 'fixture-token');
      calls.push('lock');
      const result = await work(client, { id: 42, sid: 'old', fresh: true });
      if (commitError) throw commitError;
      calls.push('commit');
      return result;
    },
    { nativeTotpUri: () => assert.fail(), matchNativeTotpStep: () => assert.fail() },
    {
      collectionConfig(instance) {
        assert.equal(instance, payload);
        calls.push('config');
        return config;
      },
      fieldsToSign(input) {
        calls.push(['fields', input]);
        return fields;
      },
      secret(instance) {
        assert.equal(instance, payload);
        calls.push('secret');
        return instance.secret;
      },
      async sign(input) {
        calls.push(['sign', input]);
        if (signingError) throw signingError;
        return { token: 'signed-fixture' };
      },
    },
  );
  return { service: create(payload, context), calls, config, fields, row };
}

const recover = (f) => f.service.recover('fixture-token', '1'.repeat(32));

test('typed adapter preserves rotation, trusted signing arguments and commit order', async () => {
  const f = fixture();
  const result = await recover(f);
  assert.equal(result.token, 'signed-fixture');
  assert.equal(result.tokenExpiration, 60);
  assert.notEqual(result.sid, 'old');
  assert.deepEqual(f.calls, [
    'lock',
    ['rotate', [42, 'old', result.sid, factorId]],
    'config',
    ['fields', {
      collectionConfig: f.config,
      email: f.row.email,
      user: { id: 42, email: f.row.email, collection: 'users' },
      sid: result.sid,
    }],
    'secret',
    ['sign', { fieldsToSign: f.fields, secret: 'fixture-secret', tokenExpiration: 60 }],
    ['audit', ['recover', 'accepted', 42, 42]],
    'commit',
  ]);
});

test('failed rotation and invalid expiry do not sign or accept', async () => {
  const rotation = fixture({ rotated: 0 });
  await assert.rejects(recover(rotation), /Rotação de sessão não confirmada/);
  assert.equal(rotation.calls.includes('config'), false);
  const expiry = fixture({ cap: 0 });
  await assert.rejects(recover(expiry), /Validade do assinante MFA inválida/);
  assert.equal(expiry.calls.includes('secret'), false);
  assert.equal(expiry.calls.some((call) => call[0] === 'audit'), false);
});

test('signing or commit failure does not return a token', async () => {
  const failure = new Error('fixture failure');
  const signer = fixture({ signingError: failure });
  await assert.rejects(recover(signer), (error) => error === failure);
  assert.equal(signer.calls.some((call) => call[0] === 'audit'), false);
  const commit = fixture({ commitError: failure });
  await assert.rejects(recover(commit), (error) => error === failure);
  assert.equal(commit.calls.includes('commit'), false);
});
