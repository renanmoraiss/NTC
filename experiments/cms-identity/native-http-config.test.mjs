import assert from 'node:assert/strict';
import test from 'node:test';
import { requireNativeHttpConfig, requireNativeHttpEnvironment } from './native-http-config.mts';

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
