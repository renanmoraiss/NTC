import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeAdminConfigCore } from './native-admin-config-core.mts';

const env = { connectionString: 'fixture', origin: 'http://127.0.0.1:3201', secret: 'fixture' };
const deny = () => false;
const access = { authenticate: async () => ({ user: null }), admin: async () => false };
const boundary = () => ({
  admin: { disable: true, user: 'users' },
  graphQL: { disable: true },
  i18n: { fallbackLanguage: 'pt' },
  collections: [
    { slug: 'users', endpoints: false, admin: { useAsTitle: 'email' }, auth: { verify: true, useSessions: true, useAPIKey: false }, access: { admin: deny, create: deny }, fields: [{ name: 'role' }] },
    { slug: 'entries', endpoints: false, admin: { group: 'Editorial' }, access: { read: deny, update: deny }, fields: [{ name: 'title' }] },
  ],
});
const build = (source, db = (options) => options) => createNativeAdminConfigCore(source, env, 'ntc', access, db);

test('presentation disables native password fallback and preserves closed collection permissions', async () => {
  const source = boundary();
  const config = build(source);
  const [users, entries] = config.collections;
  assert.equal(users.auth.verify, true);
  assert.equal(users.auth.useSessions, true);
  assert.deepEqual(users.auth.disableLocalStrategy, { enableFields: true });
  assert.equal(users.auth.removeTokenFromResponses, true);
  assert.deepEqual(users.auth.strategies, [{ name: 'ntc-native-mfa', authenticate: access.authenticate }]);
  assert.equal(users.access.admin, access.admin);
  assert.equal(users.access.create, deny);
  assert.equal(entries.access, source.collections[1].access);
  assert.equal(await users.access.admin({}), false);
  assert.ok(config.collections.every((item) => item.admin.hidden === true));
  assert.equal(entries.admin.group, 'Editorial');
  assert.equal(source.collections[0].auth.disableLocalStrategy, undefined);
  assert.equal(source.collections[0].admin.hidden, undefined);
});

test('database is read-only and presentation keeps routes, locale and branding', () => {
  const config = build(boundary());
  assert.deepEqual(config.db, {
    pool: { connectionString: 'fixture', max: 2, connectionTimeoutMillis: 5000, options: '-c default_transaction_read_only=on' },
    push: false, disableCreateDatabase: true,
  });
  assert.deepEqual(config.cors, [env.origin]);
  assert.deepEqual(config.csrf, [env.origin]);
  assert.equal(config.cookiePrefix, 'ntc');
  assert.equal(config.routes.admin, '/ntc-native-admin');
  assert.equal(config.admin.user, 'users');
  assert.equal(config.admin.disable, false);
  assert.equal(config.admin.autoLogin, false);
  assert.equal(config.admin.autoRefresh, false);
  assert.equal(config.admin.meta.titleSuffix, ' | NTC / UNIFEI');
  assert.equal(config.admin.components.graphics.Icon, '/app/ntc-native-admin/branding/Brand.tsx#Icon');
  assert.equal(config.i18n.fallbackLanguage, 'pt');
  assert.equal(config.graphQL.disable, true);
});

test('missing, reordered or duplicate native identity is rejected before database construction', () => {
  for (const collections of [[], [{ slug: 'entries' }], [...boundary().collections].reverse(), [boundary().collections[0], boundary().collections[0]]]) {
    assert.throws(() => build({ ...boundary(), collections }, () => { throw new Error('unexpected database'); }), /Identidade nativa indisponível/);
  }
});

test('rejects open or ambiguous source boundaries before constructing the database adapter', () => {
  const changes = [
    (b) => { b.admin.disable = false; },
    (b) => { b.admin.user = 'entries'; },
    (b) => { b.graphQL.disable = false; },
    (b) => { delete b.graphQL; },
    (b) => { b.collections[0].endpoints = []; },
    (b) => { delete b.collections[1].endpoints; },
    (b) => { b.collections[1].auth = {}; },
    (b) => { b.collections.push({ ...b.collections[1] }); },
    (b) => { delete b.collections[0].auth; },
    (b) => { b.collections[0].auth.verify = false; },
    (b) => { b.collections[0].auth.useSessions = false; },
    (b) => { b.collections[0].auth.useAPIKey = true; },
  ];
  for (const change of changes) {
    const source = boundary();
    change(source);
    assert.throws(() => build(source, () => assert.fail('unexpected database')), /Modelo administrativo não está fechado/);
  }
});
