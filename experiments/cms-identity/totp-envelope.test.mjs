import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openTotpSecret, sealTotpSecret } from './totp-envelope.mts';

const key = randomBytes(32);
const secret = randomBytes(20);
const context = { accountId: randomUUID(), factorId: randomUUID(), keyVersion: 1 };

test('envelope autenticado preserva segredo TOTP e tamanhos fixos', () => {
  const envelope = sealTotpSecret(secret, key, context);
  assert.equal(envelope.nonce.length, 12);
  assert.equal(envelope.ciphertext.length, 20);
  assert.equal(envelope.authTag.length, 16);
  assert.deepEqual(openTotpSecret(envelope, key, context), secret);
  assert.notDeepEqual(envelope.ciphertext, secret);
});

test('cada cifragem gera nonce novo', () => {
  const first = sealTotpSecret(secret, key, context);
  const second = sealTotpSecret(secret, key, context);
  assert.notDeepEqual(first.nonce, second.nonce);
  assert.notDeepEqual(first.ciphertext, second.ciphertext);
});

test('chave incorreta não decifra o envelope', () => {
  const envelope = sealTotpSecret(secret, key, context);
  assert.throws(() => openTotpSecret(envelope, randomBytes(32), context));
});

for (const field of ['accountId', 'factorId', 'keyVersion']) {
  test('vincula envelope ao contexto ' + field, () => {
    const envelope = sealTotpSecret(secret, key, context);
    const changed = { ...context, [field]: field === 'keyVersion' ? 2 : randomUUID() };
    assert.throws(() => openTotpSecret(envelope, key, changed));
  });
}

for (const field of ['nonce', 'ciphertext', 'authTag']) {
  test('recusa adulteração de ' + field, () => {
    const envelope = sealTotpSecret(secret, key, context);
    const changed = Buffer.from(envelope[field]);
    changed[0] ^= 1;
    assert.throws(() => openTotpSecret({ ...envelope, [field]: changed }, key, context));
  });
}

test('rejeita formatos e versões fora do contrato', () => {
  const envelope = sealTotpSecret(secret, key, context);
  for (const changed of [
    { ...context, accountId: 'invalid' },
    { ...context, factorId: null },
    { ...context, keyVersion: 0 },
    { ...context, keyVersion: 1.5 },
    { ...context, keyVersion: 2147483648 },
  ]) {
    assert.throws(() => sealTotpSecret(secret, key, changed));
    assert.throws(() => openTotpSecret(envelope, key, changed));
  }
  assert.throws(() => sealTotpSecret(Buffer.alloc(19), key, context));
  assert.throws(() => sealTotpSecret(secret, Buffer.alloc(31), context));
  assert.throws(() => openTotpSecret({ ...envelope, authTag: Buffer.alloc(15) }, key, context));
  assert.throws(() => openTotpSecret(null, key, context));
});

test('nega contextos e envelopes que sejam arrays ou funções', () => {
  const key = randomBytes(32), secret = randomBytes(20);
  const context = { accountId: randomUUID(), factorId: randomUUID(), keyVersion: 1 };
  const envelope = sealTotpSecret(secret, key, context);
  for (const value of [Object.assign([], context), Object.assign(() => {}, context)]) {
    assert.throws(() => sealTotpSecret(secret, key, value), /Contexto criptográfico MFA inválido/);
    assert.throws(() => openTotpSecret(envelope, key, value), /Contexto criptográfico MFA inválido/);
  }
  for (const value of [Object.assign([], envelope), Object.assign(() => {}, envelope)]) {
    assert.throws(() => openTotpSecret(value, key, context), /Envelope MFA inválido/);
  }
});
