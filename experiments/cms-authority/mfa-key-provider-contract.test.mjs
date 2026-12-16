import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';
import test from 'node:test';
import { createAuthorizedMfaSealer, createExperimentalMfaKeyProvider, createManagedMfaOperations } from './mfa-key-provider.mts';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function fixture() {
  const provider = createExperimentalMfaKeyProvider();
  const keyId = await provider.provision.provisionKey({ version: 1 });
  const binding = { accountId: randomUUID(), factorId: randomUUID(), keyId, keyVersion: 1 };
  const secret = Buffer.alloc(20, 19);
  provider.control.activate({ version: 1, keyId });
  const envelope = await provider.crypto.seal(binding, '1', secret);
  let ordinal = 1;
  return { provider, binding, secret, envelope, usage: { reserveUse: async () => String(++ordinal) } };
}
const denied = /^Error: Provedor criptográfico MFA indisponível\.$/;

test('interfaces isoladas, reserva antes da cifra, cópia zerada e leitura autenticada', async () => {
  const f = await fixture();
  const events = [];
  let copy;
  const seal = createAuthorizedMfaSealer({ usage: { reserveUse(binding) { assert.ok(Object.isFrozen(binding)); events.push('reserve'); return '2'; } }, crypto: { seal(binding, ordinal, secret) { events.push('seal'); copy = secret; return f.provider.crypto.seal(binding, ordinal, secret); } } });
  const envelope = await seal(f.binding, f.secret);
  assert.deepEqual(events, ['reserve', 'seal']);
  assert.deepEqual(copy, Buffer.alloc(20));
  assert.deepEqual(await f.provider.crypto.open(f.binding, envelope), f.secret);
  assert.deepEqual(Object.keys(f.provider.provision), ['provisionKey']);
  assert.deepEqual(Object.keys(f.provider.control).sort(), ['activate', 'fence']);
  assert.deepEqual(Object.keys(f.provider.crypto).sort(), ['open', 'seal']);
});

test('ordinais inválidos e vínculos não estruturados não alcançam cifra', async () => {
  const f = await fixture(); let calls = 0;
  for (const ordinal of [null, '0', '01', '1048577', 1]) {
    const seal = createAuthorizedMfaSealer({ usage: { reserveUse: () => ordinal }, crypto: { seal: () => ++calls } });
    await assert.rejects(seal(f.binding, f.secret), denied);
  }
  const seal = createAuthorizedMfaSealer({ usage: { reserveUse: () => { throw Error('unexpected'); } }, crypto: { seal: () => ++calls } });
  for (const binding of [Object.assign([], f.binding), Object.assign(() => {}, f.binding)]) await assert.rejects(seal(binding, f.secret), denied);
  assert.equal(calls, 0);
});

test('resposta perdida não repete cifra, não reutiliza ordinal e apaga cópia', async () => {
  const f = await fixture(); let calls = 0, copy;
  const seal = createAuthorizedMfaSealer({ usage: f.usage, crypto: { async seal(binding, ordinal, seed) { calls++; copy = seed; await f.provider.crypto.seal(binding, ordinal, seed); throw Error('private'); } } });
  await assert.rejects(seal(f.binding, f.secret), denied);
  assert.equal(calls, 1); assert.deepEqual(copy, Buffer.alloc(20));
  await assert.rejects(f.provider.crypto.seal(f.binding, '2', f.secret), denied);
});

test('fence bloqueia cifra, preserva leitura histórica e invalida candidatos antigos', async () => {
  const f = await fixture(); f.provider.control.fence();
  await assert.rejects(f.provider.crypto.seal(f.binding, '2', f.secret), denied);
  assert.deepEqual(await f.provider.crypto.open(f.binding, f.envelope), f.secret);
  const abandoned = await f.provider.provision.provisionKey({ version: 2 }); f.provider.control.fence();
  assert.throws(() => f.provider.control.activate({ version: 2, keyId: abandoned }), denied);
  const keyId = await f.provider.provision.provisionKey({ version: 3 }); f.provider.control.activate({ version: 3, keyId });
  const binding = { ...f.binding, keyVersion: 3, keyId };
  assert.deepEqual(await f.provider.crypto.open(binding, await f.provider.crypto.seal(binding, '1', f.secret)), f.secret);
  assert.deepEqual(await f.provider.crypto.open(f.binding, f.envelope), f.secret);
});

test('ordinais concorrentes fora de ordem não repetem cifra', async () => {
  const f = await fixture();
  const results = await Promise.allSettled(['3', '3', '2'].map(n => f.provider.crypto.seal(f.binding, n, f.secret)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
});

test('reserva tardia mantém vaga e não permite cifra após timeout', async () => {
  const f = await fixture(); const pending = deferred(); let calls = 0, signal;
  const managed = createManagedMfaOperations({ sealLimit: 1, sealTimeoutMs: 20, usage: { reserveUse(binding, options) { signal = options.signal; return pending.promise; } }, crypto: { ...f.provider.crypto, seal() { calls++; } } });
  await assert.rejects(managed.seal(f.binding, f.secret), denied);
  assert.ok(signal.aborted); assert.equal(managed.control.status().sealing, 1);
  await assert.rejects(managed.seal(f.binding, f.secret), denied);
  assert.deepEqual(await managed.open(f.binding, f.envelope), f.secret);
  pending.resolve('2'); await nextTurn(); assert.equal(calls, 0); assert.equal(managed.control.status().sealing, 0);
});

test('cifra incerta mantém cópia até término real e nunca repete', async () => {
  const f = await fixture(); const pending = deferred(); let copy, calls = 0, signal;
  const managed = createManagedMfaOperations({ sealLimit: 1, sealTimeoutMs: 20, usage: f.usage, crypto: { ...f.provider.crypto, seal(binding, ordinal, seed, options) { copy = seed; calls++; signal = options.signal; return pending.promise; } } });
  await assert.rejects(managed.seal(f.binding, f.secret), denied);
  assert.ok(signal.aborted); assert.deepEqual(copy, f.secret); assert.equal(managed.control.status().sealing, 1);
  await assert.rejects(managed.seal(f.binding, f.secret), denied);
  pending.reject(Error('private')); await nextTurn(); assert.deepEqual(copy, Buffer.alloc(20)); assert.equal(calls, 1); assert.equal(managed.control.status().sealing, 0);
});

test('decifragem tardia apaga segredo e conserva vaga até término', async () => {
  const f = await fixture(); const pending = deferred(); let signal;
  const managed = createManagedMfaOperations({ usage: f.usage, openLimit: 1, openTimeoutMs: 20, crypto: { ...f.provider.crypto, open(binding, envelope, options) { signal = options.signal; return pending.promise; } } });
  await assert.rejects(managed.open(f.binding, f.envelope), denied);
  assert.ok(signal.aborted); assert.equal(managed.control.status().opening, 1);
  await assert.rejects(managed.open(f.binding, f.envelope), denied);
  const late = Buffer.from(f.secret); pending.resolve(late); await nextTurn();
  assert.deepEqual(late, Buffer.alloc(20)); assert.equal(managed.control.status().opening, 0);
});

test('stop terminal cancela ambas capacidades sem liberar vagas cedo', async () => {
  const f = await fixture(); const reserve = deferred(), read = deferred();
  const managed = createManagedMfaOperations({ usage: { reserveUse: () => reserve.promise }, crypto: { ...f.provider.crypto, open: () => read.promise } });
  const pending = Promise.allSettled([managed.seal(f.binding, f.secret), managed.open(f.binding, f.envelope)]);
  managed.control.stop(); managed.control.stop();
  assert.ok((await pending).every(r => r.status === 'rejected'));
  assert.deepEqual(managed.control.status(), { stopped: true, sealing: 1, opening: 1 });
  const late = Buffer.from(f.secret); reserve.resolve('2'); read.resolve(late); await nextTurn();
  assert.deepEqual(late, Buffer.alloc(20)); assert.deepEqual(managed.control.status(), { stopped: true, sealing: 0, opening: 0 });
  await assert.rejects(managed.open(f.binding, f.envelope), denied);
});

test('deadline monotônico e resposta inválida limpam segredo', async () => {
  const f = await fixture();
  for (const malformed of [false, true]) {
    const late = Buffer.alloc(malformed ? 19 : 20, 7);
    const managed = createManagedMfaOperations({ usage: f.usage, openTimeoutMs: 10, crypto: { ...f.provider.crypto, open() { if (!malformed) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30); return late; } } });
    await assert.rejects(managed.open(f.binding, f.envelope), denied);
    assert.deepEqual(late, Buffer.alloc(late.length)); assert.equal(managed.control.status().opening, 0);
  }
});
