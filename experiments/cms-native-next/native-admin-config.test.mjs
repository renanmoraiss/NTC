import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNativeAdminPresentation } from './native-admin-config.mts';
import { createAdminContentAdapter } from '../cms-admin/admin-content-boundary.mts';
import { composeContentBoundary } from '../cms-content/content-model.mts';
import { createNativeMfaBoundary } from '../cms-identity/native-mfa-boundary.mts';

const environment = { connectionString: 'fixture', origin: 'http://127.0.0.1:3201', secret: 'fixture' };
const identity = { id: 42, email: 'fixture@example.invalid', collection: 'users', _strategy: 'ntc-native-mfa' };
const model = createAdminContentAdapter(() => composeContentBoundary(createNativeMfaBoundary()), { fixture: 'pt' });
function fixture() {
  const calls = [];
  const ports = {
    readEnvironment() { calls.push('environment'); return environment; },
    integrated() { calls.push('integrated'); return true; },
    createBoundary() { calls.push('boundary'); return model(); },
    cookiePrefix: 'ntc-native-ci',
    async resolveIdentity(headers) { calls.push(['resolve', headers]); return identity; },
    makeDatabase(options) { calls.push('database'); return options; },
    async build(input) { calls.push('build'); return { ...input, endpoints: [{ path: 'default' }] }; },
  };
  return { calls, ports };
}

test('presentation builder uses the closed model, read-only database and MFA authority', async () => {
  const f = fixture();
  const config = await buildNativeAdminPresentation(f.ports);
  assert.deepEqual(f.calls, ['environment', 'integrated', 'boundary', 'database', 'build']);
  assert.deepEqual(config.endpoints, []);
  assert.equal(config.collections.length, 11);
  assert.equal(config.db.pool.options, '-c default_transaction_read_only=on');
  assert.equal(config.db.push, false);
  assert.equal(config.cookiePrefix, 'ntc-native-ci');
  assert.equal(config.graphQL.disable, true);
  assert.equal(config.admin.disable, false);
  const users = config.collections[0];
  assert.deepEqual(users.auth.disableLocalStrategy, { enableFields: true });
  assert.equal(users.auth.removeTokenFromResponses, true);
  assert.equal(users.access.create(), false);
  assert.equal(config.collections[1].access.update(), false);
  const headers = new Headers({ host: '127.0.0.1:3201' });
  assert.deepEqual(await users.auth.strategies[0].authenticate({ headers }), { user: identity });
  assert.equal(await users.access.admin({ req: { headers, user: identity } }), true);
  assert.equal(await users.access.admin({ req: { headers, user: { ...identity, id: 43 } } }), false);
});

test('fixture denial is synchronous and occurs before model or framework construction', () => {
  const f = fixture();
  f.ports.integrated = () => { f.calls.push('integrated'); return false; };
  assert.throws(() => buildNativeAdminPresentation(f.ports), /exclusiva da fixture integrada/);
  assert.deepEqual(f.calls, ['environment', 'integrated']);
});

test('closed model and framework errors propagate without returning a configuration', async () => {
  const invalid = fixture();
  invalid.ports.createBoundary = () => ({ ...model(), admin: { disable: false } });
  assert.throws(() => buildNativeAdminPresentation(invalid.ports), /Modelo administrativo não está fechado/);
  assert.deepEqual(invalid.calls, ['environment', 'integrated']);
  const failure = new Error('framework build failed');
  const f = fixture();
  f.ports.build = async () => { throw failure; };
  await assert.rejects(buildNativeAdminPresentation(f.ports), (error) => error === failure);
});
