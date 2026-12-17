import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveNativeAdminActor } from './native-admin-session-core.mts';

const identity = { id: 7, email: 'editor@example.test', collection: 'users', _strategy: 'ntc-native-mfa' };
const payload = {};
function authority(result = identity, admitted = true) {
  const calls = [];
  return { calls, async load() { calls.push('load'); return payload; },
    async admit(instance) { assert.equal(instance, payload); calls.push('admit'); return admitted; },
    async authorize(instance, token) { assert.equal(instance, payload); assert.equal(token, 'fixture-token'); calls.push('authorize'); return result; } };
}

test('preserva a ordem e a identidade mínima da autoridade MFA', async () => {
  const service = authority();
  assert.deepEqual(await resolveNativeAdminActor('fixture-token', service), identity);
  assert.deepEqual(service.calls, ['load', 'admit', 'authorize']);
  const textual = { ...identity, id: '7' };
  assert.deepEqual(await resolveNativeAdminActor('fixture-token', authority(textual)), textual);
});
test('admissão negada não chama a autoridade MFA', async () => {
  const service = authority(identity, false);
  assert.equal(await resolveNativeAdminActor('fixture-token', service), null);
  assert.deepEqual(service.calls, ['load', 'admit']);
});
test('nega resultados booleanos, incompletos ou incompatíveis', async () => {
  for (const value of [null, false, true, [], {}, { ...identity, id: 0 }, { ...identity, id: ' 7' }, { ...identity, email: 7 }, { ...identity, collection: 'other' }, { ...identity, _strategy: 'password' }]) {
    assert.equal(await resolveNativeAdminActor('fixture-token', authority(value)), null);
  }
});
test('falhas em cada etapa não produzem identidade nem executam etapas seguintes', async () => {
  for (const stage of ['load', 'admit', 'authorize']) {
    const service = authority();
    service[stage] = async () => { service.calls.push(stage); throw new Error('fixture failure'); };
    assert.equal(await resolveNativeAdminActor('fixture-token', service), null);
    assert.deepEqual(service.calls, ['load', 'admit', 'authorize'].slice(0, ['load', 'admit', 'authorize'].indexOf(stage) + 1));
  }
});

test('admissão exige true explícito, sem coerção de respostas externas', async () => {
  for (const value of [null, undefined, 0, 1, 'true', {}, []]) {
    const service = authority(identity, false);
    service.admit = async () => { service.calls.push('admit'); return value; };
    assert.equal(await resolveNativeAdminActor('fixture-token', service), null);
    assert.deepEqual(service.calls, ['load', 'admit']);
  }
});
test('a projeção não propaga campos extras retornados pela autoridade', async () => {
  const extra = { ...identity, role: 'administrator', secret: 'synthetic-fixture' };
  const result = await resolveNativeAdminActor('fixture-token', authority(extra));
  assert.deepEqual(result, identity);
  assert.notEqual(result, extra);
});
