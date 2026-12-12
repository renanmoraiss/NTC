import assert from 'node:assert/strict';
import { createSecretKey, randomBytes, randomUUID, webcrypto } from 'node:crypto';
import test from 'node:test';
import {
  generateNativeTotpSeed,
  NativeTotpEnvelopeError,
  openNativeTotpSeed,
  sealNativeTotpSeed,
} from './native-totp-envelope.mjs';

function fixture() {
  return {
    key: createSecretKey(randomBytes(32)),
    keyId: 'fixture-a',
    scope: randomUUID(),
    accountId: 1,
    factorId: randomUUID(),
  };
}

function rejectEnvelope(work) {
  assert.throws(work, {
    name: 'NativeTotpEnvelopeError',
    message: 'Envelope de fator inválido.',
  });
}

function replacePart(envelope, index, replacement) {
  const parts = envelope.split('.');
  parts[index] = replacement;
  return parts.join('.');
}

function mutatePart(envelope, index) {
  const part = envelope.split('.')[index];
  const replacement = (part[0] === 'A' ? 'B' : 'A') + part.slice(1);
  return replacePart(envelope, index, replacement);
}

test('gera segredo de 160 bits e recupera bytes sem alterar a entrada', () => {
  const context = fixture();
  const seed = generateNativeTotpSeed();
  assert.equal(seed.length, 20);
  const original = Buffer.from(seed);
  const envelope = sealNativeTotpSeed(seed, context);
  assert.deepEqual(openNativeTotpSeed(envelope, context), original);
  assert.deepEqual(seed, original);
  assert.equal(envelope.split('.').length, 5);
  assert.ok(!envelope.includes(seed.toString('hex')));
  assert.ok(!envelope.includes(seed.toString('base64url')));
});

test('cifragens do mesmo segredo usam nonces novos de 96 bits', () => {
  const context = fixture();
  const seed = generateNativeTotpSeed();
  const nonces = new Set();
  for (let i = 0; i < 64; i += 1) {
    const envelope = sealNativeTotpSeed(seed, context);
    const nonce = envelope.split('.')[2];
    assert.equal(Buffer.from(nonce, 'base64url').length, 12);
    nonces.add(nonce);
    assert.deepEqual(openNativeTotpSeed(envelope, context), seed);
  }
  assert.equal(nonces.size, 64);
});

for (const [label, index] of [
  ['versão', 0],
  ['identificador da chave', 1],
  ['nonce', 2],
  ['texto cifrado', 3],
  ['tag', 4],
]) {
  test('recusa alteração de ' + label, () => {
    const context = fixture();
    const envelope = sealNativeTotpSeed(generateNativeTotpSeed(), context);
    rejectEnvelope(() => openNativeTotpSeed(mutatePart(envelope, index), context));
  });
}

test('não permite relabeling da chave, mesmo quando os bytes da chave são iguais', () => {
  const context = fixture();
  const envelope = sealNativeTotpSeed(generateNativeTotpSeed(), context);
  const other = { ...context, keyId: 'fixture-b' };
  const relabeled = replacePart(envelope, 1, other.keyId);
  rejectEnvelope(() => openNativeTotpSeed(relabeled, other));
});

for (const [label, changed] of [
  ['conta', () => ({ accountId: 2 })],
  ['fator', () => ({ factorId: randomUUID() })],
  ['implantação', () => ({ scope: randomUUID() })],
  ['chave', () => ({ key: createSecretKey(randomBytes(32)) })],
]) {
  test('não abre envelope em outra ' + label, () => {
    const context = fixture();
    const envelope = sealNativeTotpSeed(generateNativeTotpSeed(), context);
    const wrong = { ...context, ...changed() };
    rejectEnvelope(() => openNativeTotpSeed(envelope, wrong));
  });
}

test('recusa comprimentos e codificações ambíguas, sem fallback', () => {
  const context = fixture();
  const envelope = sealNativeTotpSeed(generateNativeTotpSeed(), context);
  const parts = envelope.split('.');
  // A tag de 16 bytes termina com quatro bits de padding não significativos.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const last = alphabet.indexOf(parts[4].at(-1));
  const alias = parts[4].slice(0, -1) + alphabet[last + 1];
  assert.deepEqual(Buffer.from(alias, 'base64url'), Buffer.from(parts[4], 'base64url'));
  for (const invalid of [
    null,
    '',
    'x'.repeat(104),
    envelope + '.',
    parts.slice(0, 4).join('.'),
    replacePart(envelope, 2, parts[2] + '='),
    replacePart(envelope, 3, ''),
    replacePart(envelope, 4, parts[4].slice(0, -2)),
    replacePart(envelope, 4, alias),
    replacePart(envelope, 4, parts[4] + '\n'),
  ]) {
    rejectEnvelope(() => openNativeTotpSeed(invalid, context));
  }
});

test('recusa chaves, contextos e segredos fora do contrato', () => {
  const context = fixture();
  const seed = generateNativeTotpSeed();
  for (const changed of [
    { key: randomBytes(32) },
    { key: createSecretKey(randomBytes(16)) },
    { keyId: '' },
    { keyId: 'unsafe.name' },
    { keyId: 'x'.repeat(33) },
    { scope: 'invalid' },
    { accountId: 0 },
    { accountId: '1' },
    { accountId: 2147483648 },
    { factorId: 'invalid' },
  ]) {
    rejectEnvelope(() => sealNativeTotpSeed(seed, { ...context, ...changed }));
  }
  for (const invalid of [null, 'plaintext', randomBytes(19), randomBytes(21)]) {
    rejectEnvelope(() => sealNativeTotpSeed(invalid, context));
  }
});

test('rotacionar chave exige abertura antiga e nova cifragem explícitas', () => {
  const previous = fixture();
  const seed = generateNativeTotpSeed();
  const oldEnvelope = sealNativeTotpSeed(seed, previous);
  const current = { ...previous, key: createSecretKey(randomBytes(32)), keyId: 'fixture-b' };
  const plaintext = openNativeTotpSeed(oldEnvelope, previous);
  try {
    const rotated = sealNativeTotpSeed(plaintext, current);
    assert.deepEqual(openNativeTotpSeed(rotated, current), seed);
    rejectEnvelope(() => openNativeTotpSeed(rotated, previous));
    rejectEnvelope(() => openNativeTotpSeed(oldEnvelope, current));
  } finally {
    plaintext.fill(0);
  }
});

test('envelope interoperável com Web Crypto AES-GCM nos dois sentidos', async () => {
  const context = fixture();
  const seed = generateNativeTotpSeed();
  const exported = context.key.export();
  let webKey;
  try {
    const usages = ['encrypt', 'decrypt'];
    webKey = await webcrypto.subtle.importKey('raw', exported, 'AES-GCM', false, usages);
  } finally {
    exported.fill(0);
  }
  const { keyId, scope, accountId, factorId } = context;
  const contextFields = ['ntc:totp-seed', 'v1', keyId, scope, accountId, factorId];
  const aad = Buffer.from(JSON.stringify(contextFields));
  const envelope = sealNativeTotpSeed(seed, context);
  const encoded = envelope.split('.').slice(2);
  const [nonce, ciphertext, tag] = encoded.map((part) => Buffer.from(part, 'base64url'));
  const options = { name: 'AES-GCM', iv: nonce, additionalData: aad, tagLength: 128 };
  const combined = Buffer.concat([ciphertext, tag]);
  const decrypted = await webcrypto.subtle.decrypt(options, webKey, combined);
  assert.deepEqual(Buffer.from(decrypted), seed);
  const freshNonce = randomBytes(12);
  const encrypted = await webcrypto.subtle.encrypt({ ...options, iv: freshNonce }, webKey, seed);
  const bytes = Buffer.from(encrypted);
  const fields = [freshNonce, bytes.subarray(0, 20), bytes.subarray(20)];
  const external = ['v1', keyId, ...fields.map((part) => part.toString('base64url'))].join('.');
  assert.deepEqual(openNativeTotpSeed(external, context), seed);
  assert.ok(NativeTotpEnvelopeError.prototype instanceof Error);
});
