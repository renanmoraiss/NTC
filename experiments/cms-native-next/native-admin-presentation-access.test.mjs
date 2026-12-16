import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeAdminPresentationAccess } from './native-admin-presentation-access.mts';

const headers = new Headers({ host: '127.0.0.1:3201' });
const identity = { id: 7, email: 'editor@example.test', collection: 'users', _strategy: 'ntc-native-mfa' };
function fixture(result = identity) {
  const calls = [];
  const access = createNativeAdminPresentationAccess(async value => {
    assert.equal(value, headers);
    calls.push(value);
    return result;
  });
  return { calls, access };
}

test('estratégia administrativa delega identidade exclusivamente à autoridade nativa', async () => {
  const f = fixture();
  assert.deepEqual(await f.access.authenticate({ headers }), { user: identity });
  assert.deepEqual(f.calls, [headers]);
  assert.deepEqual(await fixture(null).access.authenticate({ headers }), { user: null });
});
test('acesso administrativo exige usuário e cabeçalhos antes da resolução', async () => {
  const f = fixture();
  for (const req of [undefined, {}, { headers }, { user: identity }]) {
    assert.equal(await f.access.admin({ req }), false);
  }
  assert.deepEqual(f.calls, []);
});
test('identidade e coleção devem corresponder sem coerção de IDs', async () => {
  const f = fixture();
  assert.equal(await f.access.admin({ req: { user: identity, headers } }), true);
  for (const user of [{ ...identity, id: '7' }, { ...identity, id: 8 }, { ...identity, collection: 'other' }, [], true, {}]) {
    assert.equal(await f.access.admin({ req: { user, headers } }), false);
  }
  const textual = { ...identity, id: '7' };
  assert.equal(await fixture(textual).access.admin({ req: { user: textual, headers } }), true);
});
test('identidade fornecida pelo request não substitui MFA válido', async () => {
  const f = fixture(null);
  assert.equal(await f.access.admin({ req: { user: { ...identity, role: 'administrator', _verified: true }, headers } }), false);
  assert.deepEqual(f.calls, [headers]);
});
test('falha da autoridade não é convertida em autorização', async () => {
  const failure = new Error('fixture unavailable');
  const access = createNativeAdminPresentationAccess(async () => { throw failure; });
  await assert.rejects(access.authenticate({ headers }), error => error === failure);
  await assert.rejects(access.admin({ req: { user: identity, headers } }), error => error === failure);
});
