import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeAdminAuthorityLoader, resolveNativeAdminActor } from './native-admin-session-core.mts';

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

test('concurrent calls share only the configuration build and revalidate each identity', async () => {
  let builds = 0;
  const loads = [];
  const admitted = [];
  const authorized = [];
  const config = {};
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  const load = createNativeAdminAuthorityLoader(() => {
    builds++;
    return pending;
  }, async (configuration) => {
    loads.push(configuration);
    assert.equal(await configuration, config);
    return payload;
  });
  let enabled = true;
  const service = {
    load,
    async admit(instance) { admitted.push(instance); return true; },
    async authorize(instance, token) {
      assert.equal(instance, payload);
      authorized.push(token);
      return enabled && token === 'first' ? identity : false;
    },
  };
  const first = resolveNativeAdminActor('first', service);
  const second = resolveNativeAdminActor('second', service);
  await Promise.resolve();
  assert.equal(builds, 1);
  assert.equal(loads.length, 0);
  finish(config);
  assert.deepEqual(await Promise.all([first, second]), [identity, null]);
  enabled = false;
  assert.equal(await resolveNativeAdminActor('first', service), null);
  assert.equal(builds, 1);
  assert.equal(loads.length, 3);
  assert.ok(loads.every((value) => value === loads[0]));
  assert.deepEqual(admitted, [payload, payload, payload]);
  assert.deepEqual(authorized, ['first', 'second', 'first']);
});

test('a rejected configuration fails closed for concurrent requests and allows a later build', async () => {
  let builds = 0;
  let loads = 0;
  let fail;
  const pending = new Promise((_, reject) => { fail = reject; });
  const load = createNativeAdminAuthorityLoader(() => {
    builds++;
    return builds === 1 ? pending : Promise.resolve({});
  }, async (configuration) => {
    await configuration;
    loads++;
    return payload;
  });
  const service = { ...authority(), load };
  const first = resolveNativeAdminActor('fixture-token', service);
  const second = resolveNativeAdminActor('fixture-token', service);
  await Promise.resolve();
  fail(new Error('configuration failed'));
  assert.deepEqual(await Promise.all([first, second]), [null, null]);
  assert.equal(builds, 1);
  assert.equal(loads, 0);
  assert.deepEqual(service.calls, []);
  assert.deepEqual(await resolveNativeAdminActor('fixture-token', service), identity);
  assert.equal(builds, 2);
  assert.equal(loads, 1);
  assert.deepEqual(service.calls, ['admit', 'authorize']);
});

test('synchronous build failure and payload load failure do not cache authentication results', async () => {
  let builds = 0;
  let loads = 0;
  const load = createNativeAdminAuthorityLoader(() => {
    if (++builds === 1) throw new Error('sync build failed');
    return Promise.resolve({});
  }, async () => {
    if (++loads === 1) throw new Error('load failed');
    return payload;
  });
  const service = { ...authority(), load };
  assert.equal(await resolveNativeAdminActor('fixture-token', service), null);
  assert.equal(await resolveNativeAdminActor('fixture-token', service), null);
  assert.deepEqual(await resolveNativeAdminActor('fixture-token', service), identity);
  assert.equal(builds, 2);
  assert.equal(loads, 2);
  assert.deepEqual(service.calls, ['admit', 'authorize']);
});
