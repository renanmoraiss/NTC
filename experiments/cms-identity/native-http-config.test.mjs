import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeHttpConfigBuilder, requireNativeHttpConfig, requireNativeHttpEnvironment } from './native-http-config.mts';

const origin = 'http://127.0.0.1:3000';
const fixture = () => ({
  collections: [
    {
      slug: 'users',
      endpoints: false,
      fields: [
        {
          name: 'sessions',
          fields: [
            { name: 'mfa_factor', hidden: true, saveToJWT: false },
            { name: 'mfa_seen', hidden: true, saveToJWT: false },
          ],
        },
      ],
    },
  ],
  auth: { jwtOrder: ['Bearer'] },
  admin: { disable: true },
  graphQL: { disable: true },
});

test('requires trusted environment and the existing loopback origin profile', () => {
  assert.equal(requireNativeHttpEnvironment(origin, true), undefined);
  assert.throws(() => requireNativeHttpEnvironment(origin, false), /não autorizada/);
  for (const value of ['https://127.0.0.1:3000', 'http://localhost:3000', 'http://127.0.0.1:3000/path', 'http://127.0.0.1', 'http://127.0.0.1:123456', 'http://example.invalid:3000']) {
    assert.throws(() => requireNativeHttpEnvironment(value, true), /não autorizada/);
  }
});

test('accepts the effective closed configuration without mutating it', () => {
  const config = fixture();
  const before = structuredClone(config);
  assert.equal(requireNativeHttpConfig(config), undefined);
  assert.deepEqual(config, before);
});

test('rejects missing or exposed MFA fields and JWT claims', () => {
  for (const name of ['mfa_factor', 'mfa_seen']) {
    for (const patch of [{ hidden: false }, { saveToJWT: true }, { name: 'other' }]) {
      const config = fixture();
      Object.assign(config.collections[0].fields[0].fields.find((field) => field.name === name), patch);
      assert.throws(() => requireNativeHttpConfig(config), /incompatível/);
    }
  }
  const missing = fixture();
  delete missing.collections[0].fields[0].fields;
  assert.throws(() => requireNativeHttpConfig(missing), /incompatível/);
  assert.throws(() => requireNativeHttpConfig({ ...fixture(), collections: [] }), /incompatível/);
});

test('rejects open endpoints, admin, GraphQL and alternative JWT sources', () => {
  for (const change of [
    (config) => { config.collections[0].endpoints = []; },
    (config) => { config.admin.disable = false; },
    (config) => { config.graphQL.disable = false; },
    (config) => { config.auth.jwtOrder = ['Cookie', 'Bearer']; },
    (config) => { config.auth.jwtOrder = []; },
  ]) {
    const config = fixture();
    change(config);
    assert.throws(() => requireNativeHttpConfig(config), /incompatível/);
  }
});

function builderFixture({ allowed = true, mutate = () => {} } = {}) {
  const calls = [];
  const database = {};
  const build = createNativeHttpConfigBuilder({
    readEnvironment() { calls.push('environment'); return { connectionString: 'fixture' }; },
    allowed() { calls.push('allowed'); return allowed; },
    makeDatabase(options) { calls.push(['database', options]); return database; },
    async build(input) {
      calls.push(['build', input]);
      const result = { ...input, endpoints: [{ path: 'framework-default' }] };
      mutate(result);
      return result;
    },
  });
  return { calls, database, build };
}

test('typed builder preserves fixture options and closes framework endpoints', async () => {
  const f = builderFixture();
  const config = await f.build({ origin, secret: 'fixture-secret' });
  assert.deepEqual(f.calls.slice(0, 3), ['environment', 'allowed', ['database', {
    pool: { connectionString: 'fixture', max: 4, connectionTimeoutMillis: 5000 },
    push: false,
    disableCreateDatabase: true,
  }]]);
  assert.equal(config.db, f.database);
  assert.deepEqual(config.endpoints, []);
  assert.equal(config.collections[0].auth.removeTokenFromResponses, false);
  assert.deepEqual(config.collections[0].auth.cookies, { sameSite: 'Strict', secure: false });
  assert.deepEqual(config.auth, { jwtOrder: ['Bearer'] });
  assert.deepEqual(config.cors, [origin]);
  assert.deepEqual(config.csrf, [origin]);
  assert.equal(config.serverURL, origin);
  assert.equal(config.cookiePrefix, 'ntc-native-ci');
  assert.equal(config.secret, 'fixture-secret');
  assert.equal(config.telemetry, false);
  assert.deepEqual(config.typescript, { autoGenerate: false });
  assert.deepEqual(config.logger, { options: { level: 'silent' } });
  assert.equal(config.collections[0].auth.verify, true);
  assert.equal(config.collections[0].auth.useSessions, true);
  assert.equal(config.collections[0].access.read(), false);
});

test('environment denial precedes framework calls and invalid effective config is rejected', async () => {
  const denied = builderFixture({ allowed: false });
  await assert.rejects(denied.build({ origin, secret: 'fixture' }), /não autorizada/);
  assert.deepEqual(denied.calls, ['environment', 'allowed']);
  const invalid = builderFixture({ mutate: (config) => { config.admin.disable = false; } });
  await assert.rejects(invalid.build({ origin, secret: 'fixture' }), /incompatível/);
});

test('repeated builds do not share mutable auth or field configuration', async () => {
  const f = builderFixture();
  const first = await f.build({ origin, secret: 'fixture' });
  first.collections[0].auth.cookies.sameSite = 'Lax';
  first.collections[0].fields[2].fields[0].hidden = false;
  const second = await f.build({ origin, secret: 'fixture' });
  assert.equal(second.collections[0].auth.cookies.sameSite, 'Strict');
  assert.equal(second.collections[0].fields[2].fields[0].hidden, true);
});
