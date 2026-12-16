import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createAuthorizedMfaSealer,
  createExperimentalMfaKeyProvider,
} from './mfa-key-provider.mts';

async function fixture(activate = true) {
  const provider = createExperimentalMfaKeyProvider();
  const keyId = await provider.provision.provisionKey({ version: 1 });
  const binding = { accountId: randomUUID(), factorId: randomUUID(), keyId, keyVersion: 1 };
  const secret = randomBytes(20);
  if (activate) provider.control.activate({ version: 1, keyId });
  return { provider, binding, secret };
}

test('interfaces separadas não exportam material de chave', async () => {
  const { provider } = await fixture();
  assert.deepEqual(Object.keys(provider.provision), ['provisionKey']);
  assert.deepEqual(Object.keys(provider.control).sort(), ['activate', 'fence']);
  assert.deepEqual(Object.keys(provider.crypto).sort(), ['open', 'seal']);
  assert.ok(Object.values(provider).every(Object.isFrozen));
});

test('reserva confirmada precede cifra e segredo entregue é descartado', async () => {
  const { provider, binding, secret } = await fixture();
  const original = Buffer.from(secret);
  const events = [];
  let passed;
  const seal = createAuthorizedMfaSealer({
    usage: {
      async reserveUse(context) {
        assert.deepEqual(context, binding);
        assert.ok(Object.isFrozen(context));
        events.push('reserve');
        return '1';
      },
    },
    crypto: {
      async seal(context, ordinal, copy) {
        events.push('seal');
        passed = copy;
        return provider.crypto.seal(context, ordinal, copy);
      },
    },
  });
  const envelope = await seal(binding, secret);
  assert.deepEqual(events, ['reserve', 'seal']);
  assert.deepEqual(await provider.crypto.open(binding, envelope), original);
  assert.deepEqual(passed, Buffer.alloc(20));
  assert.deepEqual(secret, original);
});

for (const result of [null, '0', '01', '1048577', 1]) {
  test('ordinal inválido não alcança provedor: ' + String(result), async () => {
    const { binding, secret } = await fixture();
    let calls = 0;
    const seal = createAuthorizedMfaSealer({
      usage: { reserveUse: async () => result },
      crypto: { seal: async () => ++calls },
    });
    await assert.rejects(seal(binding, secret));
    assert.equal(calls, 0);
  });
}

test('reserva incerta não cifra nem é repetida', async () => {
  const { binding, secret } = await fixture();
  let reservations = 0;
  let calls = 0;
  const seal = createAuthorizedMfaSealer({
    usage: {
      async reserveUse() {
        reservations += 1;
        throw new Error('diagnóstico privado');
      },
    },
    crypto: { seal: async () => ++calls },
  });
  await assert.rejects(seal(binding, secret), /^Error: Provedor criptográfico MFA indisponível\.$/);
  assert.equal(reservations, 1);
  assert.equal(calls, 0);
});

test('resposta perdida do provedor não repete cifra e ordinal não é reutilizado', async () => {
  const { provider, binding, secret } = await fixture();
  let calls = 0;
  let captured;
  const seal = createAuthorizedMfaSealer({
    usage: { reserveUse: async () => '1' },
    crypto: {
      async seal(context, ordinal, copy) {
        calls += 1;
        captured = copy;
        await provider.crypto.seal(context, ordinal, copy);
        throw new Error('resposta perdida');
      },
    },
  });
  await assert.rejects(seal(binding, secret));
  assert.equal(calls, 1);
  assert.deepEqual(captured, Buffer.alloc(20));
  await assert.rejects(provider.crypto.seal(binding, '1', secret));
});

test('resposta com identidade incorreta é recusada e cópia apagada', async () => {
  const { provider, binding, secret } = await fixture();
  let captured;
  const seal = createAuthorizedMfaSealer({
    usage: { reserveUse: async () => '1' },
    crypto: {
      async seal(context, ordinal, copy) {
        captured = copy;
        const envelope = await provider.crypto.seal(context, ordinal, copy);
        return { ...envelope, keyId: randomUUID() };
      },
    },
  });
  await assert.rejects(seal(binding, secret));
  assert.deepEqual(captured, Buffer.alloc(20));
});

test('chave candidata não cifra; fence invalida a geração abandonada', async () => {
  const { provider, binding, secret } = await fixture(false);
  await assert.rejects(provider.crypto.seal(binding, '1', secret));
  provider.control.fence();
  assert.throws(() => provider.control.activate({ version: 1, keyId: binding.keyId }));
  const keyId = await provider.provision.provisionKey({ version: 1 });
  assert.notEqual(keyId, binding.keyId);
  provider.control.activate({ version: 1, keyId });
  await assert.rejects(provider.crypto.seal(binding, '1', secret));
});

test('fence e rotação preservam leitura histórica, não autorização de cifra', async () => {
  const { provider, binding, secret } = await fixture();
  const envelope = await provider.crypto.seal(binding, '1', secret);
  provider.control.fence();
  await assert.rejects(provider.crypto.seal(binding, '2', secret));
  assert.deepEqual(await provider.crypto.open(binding, envelope), secret);
  await assert.rejects(provider.provision.provisionKey({ version: 1 }));
  const keyId = await provider.provision.provisionKey({ version: 2 });
  provider.control.activate({ version: 2, keyId });
  const next = { ...binding, keyId, keyVersion: 2 };
  const sealed = await provider.crypto.seal(next, '1', secret);
  assert.deepEqual(await provider.crypto.open(next, sealed), secret);
  assert.deepEqual(await provider.crypto.open(binding, envelope), secret);
  await assert.rejects(provider.crypto.seal(binding, '2', secret));
});

test('identidade, AAD e tag não podem ser trocados', async () => {
  const { provider, binding, secret } = await fixture();
  const envelope = await provider.crypto.seal(binding, '1', secret);
  await assert.rejects(provider.crypto.open({ ...binding, keyId: randomUUID() }, envelope));
  await assert.rejects(provider.crypto.open({ ...binding, factorId: randomUUID() }, envelope));
  const authTag = Buffer.from(envelope.authTag);
  authTag[0] ^= 1;
  await assert.rejects(provider.crypto.open(binding, { ...envelope, authTag }));
});

test('reserva fora de ordem e duplicidade concorrente não repetem ordinal', async () => {
  const { provider, binding, secret } = await fixture();
  const results = await Promise.allSettled([
    provider.crypto.seal(binding, '2', secret),
    provider.crypto.seal(binding, '2', secret),
    provider.crypto.seal(binding, '1', secret),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  await assert.rejects(provider.crypto.seal(binding, '1', secret));
});

test('bloqueio enquanto a reserva está pendente impede cifra', async () => {
  const { provider, binding, secret } = await fixture();
  let finish;
  const reservation = new Promise((resolve) => {
    finish = resolve;
  });
  const seal = createAuthorizedMfaSealer({
    usage: { reserveUse: () => reservation },
    crypto: provider.crypto,
  });
  const pending = seal(binding, secret);
  provider.control.fence();
  finish('1');
  await assert.rejects(pending);
});
