import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  createExperimentalMfaKeyProvider,
  createManagedMfaOperations,
} from './mfa-key-provider.mjs';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function fixture() {
  const provider = createExperimentalMfaKeyProvider();
  const keyId = await provider.provision.provisionKey({ version: 1 });
  provider.control.activate({ version: 1, keyId });
  const binding = { accountId: randomUUID(), factorId: randomUUID(), keyVersion: 1, keyId };
  const secret = randomBytes(20);
  const envelope = await provider.crypto.seal(binding, '1', secret);
  let reservations = 1;
  const usage = { reserveUse: async () => String(++reservations) };
  return { provider, binding, secret, envelope, usage, reserved: () => reservations };
}

for (const [field, value] of [
  ['sealLimit', 0],
  ['openLimit', 65],
  ['sealTimeoutMs', 5001],
  ['openTimeoutMs', NaN],
]) {
  test('configuração inválida: ' + field, () => {
    assert.throws(() => createManagedMfaOperations({ [field]: value }));
  });
}

test('cifra e leitura válidas liberam vagas sem exportar chave', async () => {
  const f = await fixture();
  const managed = createManagedMfaOperations({ usage: f.usage, crypto: f.provider.crypto });
  const envelope = await managed.seal(f.binding, f.secret);
  const result = await managed.open(f.binding, envelope);
  assert.deepEqual(result, f.secret);
  result.fill(0);
  assert.deepEqual(managed.control.status(), { stopped: false, sealing: 0, opening: 0 });
  assert.deepEqual(Object.keys(managed).sort(), ['control', 'open', 'seal']);
});

test('saturação de cifra não inicia reserva adicional nem impede leitura', async () => {
  const f = await fixture();
  const pending = deferred();
  const managed = createManagedMfaOperations({
    sealLimit: 1,
    usage: { reserveUse: () => pending.promise },
    crypto: f.provider.crypto,
  });
  const operation = managed.seal(f.binding, f.secret);
  await assert.rejects(managed.seal(f.binding, f.secret));
  assert.equal(managed.control.status().sealing, 1);
  const result = await managed.open(f.binding, f.envelope);
  assert.deepEqual(result, f.secret);
  result.fill(0);
  pending.resolve('2');
  await operation;
  assert.equal(managed.control.status().sealing, 0);
});

test('reserva tardia não permite cifrar e mantém vaga até conclusão', async () => {
  const f = await fixture();
  const pending = deferred();
  let calls = 0;
  let signal;
  const managed = createManagedMfaOperations({
    sealLimit: 1,
    sealTimeoutMs: 20,
    usage: {
      reserveUse(binding, options) {
        signal = options.signal;
        return pending.promise;
      },
    },
    crypto: { seal: () => ++calls },
  });
  await assert.rejects(managed.seal(f.binding, f.secret));
  assert.ok(signal.aborted);
  assert.equal(managed.control.status().sealing, 1);
  await assert.rejects(managed.seal(f.binding, f.secret));
  pending.resolve('2');
  await nextTurn();
  assert.equal(calls, 0);
  assert.equal(managed.control.status().sealing, 0);
});

test('cifra incerta não repete e conserva cópia até término real', async () => {
  const f = await fixture();
  const pending = deferred();
  let input;
  let signal;
  let calls = 0;
  const managed = createManagedMfaOperations({
    usage: f.usage,
    sealLimit: 1,
    sealTimeoutMs: 20,
    crypto: {
      seal(binding, ordinal, copy, options) {
        calls += 1;
        input = copy;
        signal = options.signal;
        return pending.promise;
      },
    },
  });
  await assert.rejects(managed.seal(f.binding, f.secret));
  assert.ok(signal.aborted);
  assert.equal(f.reserved(), 2);
  assert.equal(managed.control.status().sealing, 1);
  assert.deepEqual(input, f.secret);
  await assert.rejects(managed.seal(f.binding, f.secret));
  pending.reject(new Error('resposta privada tardia'));
  await nextTurn();
  assert.equal(calls, 1);
  assert.deepEqual(input, Buffer.alloc(20));
  assert.equal(managed.control.status().sealing, 0);
});

test('segredo de decifragem tardio é apagado e não entregue', async () => {
  const f = await fixture();
  const pending = deferred();
  let signal;
  const managed = createManagedMfaOperations({
    openLimit: 1,
    openTimeoutMs: 20,
    crypto: {
      open(binding, envelope, options) {
        signal = options.signal;
        return pending.promise;
      },
    },
  });
  await assert.rejects(managed.open(f.binding, f.envelope));
  assert.ok(signal.aborted);
  assert.equal(managed.control.status().opening, 1);
  await assert.rejects(managed.open(f.binding, f.envelope));
  const late = Buffer.from(f.secret);
  pending.resolve(late);
  await nextTurn();
  assert.deepEqual(late, Buffer.alloc(20));
  assert.equal(managed.control.status().opening, 0);
});

test('stop terminal solicita cancelamento de ambas as capacidades', async () => {
  const f = await fixture();
  const reserve = deferred();
  const read = deferred();
  const managed = createManagedMfaOperations({
    usage: { reserveUse: () => reserve.promise },
    crypto: { ...f.provider.crypto, open: () => read.promise },
  });
  const pending = Promise.allSettled([
    managed.seal(f.binding, f.secret),
    managed.open(f.binding, f.envelope),
  ]);
  managed.control.stop();
  managed.control.stop();
  const outcomes = await pending;
  assert.ok(outcomes.every((outcome) => outcome.status === 'rejected'));
  assert.deepEqual(managed.control.status(), { stopped: true, sealing: 1, opening: 1 });
  await assert.rejects(managed.seal(f.binding, f.secret));
  await assert.rejects(managed.open(f.binding, f.envelope));
  const late = Buffer.from(f.secret);
  reserve.resolve('2');
  read.resolve(late);
  await nextTurn();
  assert.deepEqual(late, Buffer.alloc(20));
  assert.deepEqual(managed.control.status(), { stopped: true, sealing: 0, opening: 0 });
});

test('resposta inválida de decifragem limpa buffer e libera vaga', async () => {
  const f = await fixture();
  const malformed = randomBytes(19);
  const managed = createManagedMfaOperations({ crypto: { open: async () => malformed } });
  await assert.rejects(managed.open(f.binding, f.envelope));
  assert.deepEqual(malformed, Buffer.alloc(19));
  assert.equal(managed.control.status().opening, 0);
});

test('deadline monotônico rejeita resposta mesmo com timer atrasado', async () => {
  const f = await fixture();
  const late = Buffer.from(f.secret);
  const managed = createManagedMfaOperations({
    openTimeoutMs: 10,
    crypto: {
      open() {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
        return late;
      },
    },
  });
  await assert.rejects(managed.open(f.binding, f.envelope));
  assert.deepEqual(late, Buffer.alloc(20));
  assert.equal(managed.control.status().opening, 0);
});
