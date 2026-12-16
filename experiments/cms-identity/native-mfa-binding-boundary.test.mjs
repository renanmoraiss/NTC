import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeMfaProbeBoundary } from './native-mfa-binding-boundary.mjs';
import { createNativeIdentityBoundary } from './native-identity-boundary.mts';

test('a extensão de prova não altera a configuração nativa original', () => {
  const original = createNativeIdentityBoundary();
  const probe = createNativeMfaProbeBoundary();
  assert.equal(original.collections[0].fields.length, 2);
  assert.equal(probe.collections[0].fields.length, 3);
  assert.equal(createNativeIdentityBoundary().collections[0].fields.length, 2);
});

test('a extensão mantém painel, GraphQL e endpoints fechados', async () => {
  const boundary = createNativeMfaProbeBoundary();
  const users = boundary.collections[0];
  assert.equal(boundary.admin.disable, true);
  assert.equal(boundary.graphQL.disable, true);
  assert.equal(users.endpoints, false);
  for (const check of Object.values(users.access)) {
    assert.equal(await check({}), false);
  }
});

test('o marcador de prova não é um claim nem um campo acessível', async () => {
  const boundary = createNativeMfaProbeBoundary();
  const sessions = boundary.collections[0].fields.find((item) => item.name === 'sessions');
  assert.equal(sessions.type, 'array');
  assert.equal(sessions.fields.length, 1);
  const marker = sessions.fields[0];
  assert.equal(marker.name, 'binding_probe');
  assert.equal(marker.hidden, true);
  assert.equal(marker.saveToJWT, false);
  for (const action of ['read', 'create', 'update']) {
    assert.equal(await marker.access[action]({}), false);
  }
});
