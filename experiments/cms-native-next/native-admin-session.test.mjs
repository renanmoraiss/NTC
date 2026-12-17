import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeAdminSessionAdapter } from './native-admin-session.mts';
import { readNativeAdminIdentity } from './native-admin-identity.mts';

const origin = 'http://127.0.0.1:3201';
const context = { admissionKey: Buffer.alloc(32, 7) };
const headers = (token) => new Headers(token ? { cookie: token } : {});

function fixture() {
  const calls = [];
  const configuration = {};
  const payload = {};
  const ports = {
    readEnvironment() {
      calls.push('environment');
      return { origin, secret: 'fixture' };
    },
    readContext() {
      calls.push('context');
      return context;
    },
    async build(input) {
      calls.push('build');
      assert.deepEqual(input, { origin, secret: 'fixture' });
      return configuration;
    },
    async load({ config, key }) {
      calls.push('load');
      assert.equal(await config, configuration);
      assert.equal(key, 'ntc-native-next');
      return payload;
    },
    cache(resolve) {
      calls.push('cache');
      // No React runtime in this unit test; exercise the uncached resolver.
      return resolve;
    },
    readToken(input, actualOrigin) {
      assert.equal(actualOrigin, origin);
      return input.get('cookie');
    },
    async admit(instance, key) {
      assert.equal(instance, payload);
      assert.equal(key, context.admissionKey);
      calls.push('admit');
      return true;
    },
    createMfa(instance, actualContext) {
      assert.equal(instance, payload);
      assert.equal(actualContext, context);
      return {
        async authorize(token, action, resource, work) {
          calls.push(['authorize', token]);
          assert.equal(action, 'admin.access');
          assert.equal(resource, undefined);
          assert.equal(work, readNativeAdminIdentity);
          const id = token === 'first' ? 7 : 8;
          return work({
            async query(sql, values) {
              assert.equal(sql, 'SELECT email FROM public.users WHERE id = $1');
              assert.deepEqual(values, [id]);
              return { rows: [{ email: token + '@example.invalid' }] };
            },
          }, { id });
        },
      };
    },
  };
  return { calls, ports };
}

test('empty transport token avoids authority loading and preserves initialization order', async () => {
  const f = fixture();
  const resolve = createNativeAdminSessionAdapter(f.ports);
  assert.equal(await resolve(headers()), null);
  assert.deepEqual(f.calls, ['environment', 'context', 'cache']);
});

test('configuration is shared while identities are resolved independently', async () => {
  const f = fixture();
  const resolve = createNativeAdminSessionAdapter(f.ports);
  const results = await Promise.all([resolve(headers('first')), resolve(headers('second'))]);
  assert.deepEqual(results.map(({ id, email }) => [id, email]), [
    [7, 'first@example.invalid'],
    [8, 'second@example.invalid'],
  ]);
  assert.equal(f.calls.filter((call) => call === 'build').length, 1);
  assert.equal(f.calls.filter((call) => call === 'load').length, 2);
  assert.equal(f.calls.filter((call) => call === 'admit').length, 2);
  f.ports.admit = async () => false;
  assert.equal(await resolve(headers('first')), null);
  assert.equal(f.calls.filter((call) => Array.isArray(call)).length, 2);
});

test('MFA failure denies access and synchronous environment failure prevents initialization', async () => {
  const f = fixture();
  f.ports.createMfa = () => {
    throw new Error('fixture failure');
  };
  assert.equal(await createNativeAdminSessionAdapter(f.ports)(headers('first')), null);
  const denied = fixture();
  denied.ports.readEnvironment = () => {
    throw new Error('invalid environment');
  };
  assert.throws(() => createNativeAdminSessionAdapter(denied.ports), /invalid environment/);
  assert.deepEqual(denied.calls, []);
});
