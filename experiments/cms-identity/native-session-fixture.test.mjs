import assert from 'node:assert/strict';
import test from 'node:test';
import { requireNativeSessionFixture } from './native-session-fixture.mts';

const connection = 'fixture-connection';
const denied = /Sessões experimentais não autorizadas/;
const fixture = () => ({
  db: { poolOptions: { connectionString: connection, max: 2 } },
  config: { admin: { disable: true }, graphQL: { disable: true } },
  collections: {
    users: {
      config: { endpoints: false, auth: { verify: true, useSessions: true } },
    },
  },
});

test('accepts only the closed configuration with trusted environment evidence', () => {
  const payload = fixture();
  const before = structuredClone(payload);
  assert.equal(requireNativeSessionFixture(payload, connection, true), undefined);
  assert.deepEqual(payload, before);
  assert.throws(() => requireNativeSessionFixture(payload, connection, false), denied);
  assert.throws(() => requireNativeSessionFixture(payload, 'different', true), denied);
});

test('refuses missing or insufficient pool configuration', () => {
  for (const max of [undefined, null, 0, 1, 2.5, '2', NaN, Infinity]) {
    const payload = fixture();
    payload.db.poolOptions.max = max;
    assert.throws(() => requireNativeSessionFixture(payload, connection, true), denied);
  }
  const missing = fixture();
  delete missing.db.poolOptions;
  assert.throws(() => requireNativeSessionFixture(missing, connection, true), denied);
});

test('rejects open admin, GraphQL, endpoints and incompatible auth settings', () => {
  const changes = [
    (payload) => (payload.config.admin.disable = false),
    (payload) => (payload.config.graphQL.disable = false),
    (payload) => (payload.collections.users.config.endpoints = []),
    (payload) => delete payload.collections.users,
    (payload) => delete payload.collections.users.config.auth,
    (payload) => (payload.collections.users.config.auth.verify = false),
    (payload) => (payload.collections.users.config.auth.useSessions = false),
    (payload) => (payload.collections.users.config.auth.removeTokenFromResponses = true),
  ];
  for (const change of changes) {
    const payload = fixture();
    change(payload);
    assert.throws(() => requireNativeSessionFixture(payload, connection, true), denied);
  }
});
