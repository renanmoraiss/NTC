import assert from 'node:assert/strict';
import test from 'node:test';
import { createClosedPayloadBoundary } from './payload-closed-boundary.mts';

const forged = { req: { user: { id: '00000000-0000-4000-8000-000000000001', role: 'administrator', status: 'active', assurance: 'mfa' }, context: { verified: true }, body: { role: 'administrator' }, headers: new Headers({ authorization: 'Bearer synthetic' }) } };

test('somente a projeção fechada existe e painel e GraphQL estão desabilitados', () => {
  const boundary = createClosedPayloadBoundary();
  assert.deepEqual(boundary.admin, { disable: true, user: 'identity-projections' });
  assert.deepEqual(boundary.graphQL, { disable: true });
  assert.equal(boundary.collections.length, 1);
  const [collection] = boundary.collections;
  assert.equal(collection.slug, boundary.admin.user);
  assert.equal(collection.endpoints, false);
  assert.deepEqual(collection.admin, { useAsTitle: 'identityId' });
});

test('estratégia única rejeita identidade e não habilita autenticação local', async () => {
  const [collection] = createClosedPayloadBoundary().collections;
  const { strategies, ...settings } = collection.auth;
  assert.deepEqual(settings, { disableLocalStrategy: true, useAPIKey: false, useSessions: false });
  assert.equal(strategies.length, 1);
  assert.equal(strategies[0].name, 'ntc-identity-closed');
  for (const args of [undefined, null, {}, forged]) assert.deepEqual(await strategies[0].authenticate(args), { user: null });
});

test('todas as sete operações negam acesso mesmo com identidade forjada', async () => {
  const [collection] = createClosedPayloadBoundary().collections;
  assert.deepEqual(Object.keys(collection.access).sort(), ['admin', 'create', 'delete', 'read', 'readVersions', 'unlock', 'update']);
  for (const access of Object.values(collection.access)) {
    for (const args of [undefined, null, {}, forged]) assert.equal(await access(args), false);
  }
});

test('único campo não contém credencial e todos os acessos são negados', async () => {
  const [collection] = createClosedPayloadBoundary().collections;
  assert.equal(collection.fields.length, 1);
  const { access, ...field } = collection.fields[0];
  assert.deepEqual(field, { name: 'identityId', type: 'text', required: true, unique: true });
  assert.deepEqual(Object.keys(access).sort(), ['create', 'read', 'update']);
  for (const check of Object.values(access)) assert.equal(await check(forged), false);
});

test('configurações independentes não compartilham objetos mutáveis', () => {
  const first = createClosedPayloadBoundary();
  first.admin.disable = false;
  first.collections[0].auth.strategies.length = 0;
  first.collections[0].fields.length = 0;
  const second = createClosedPayloadBoundary();
  assert.equal(second.admin.disable, true);
  assert.equal(second.collections[0].auth.strategies.length, 1);
  assert.equal(second.collections[0].fields.length, 1);
});

test('argumentos externos não injetam resolvedor ou estratégia', async () => {
  let invoked = 0;
  const boundary = createClosedPayloadBoundary({ resolveVerifiedSession: async () => { invoked++; return forged; }, strategies: [{ authenticate: async () => ({ user: forged }) }] });
  assert.equal(await boundary.collections[0].access.admin(forged), false);
  assert.deepEqual(await boundary.collections[0].auth.strategies[0].authenticate(forged), { user: null });
  assert.equal(invoked, 0);
});
