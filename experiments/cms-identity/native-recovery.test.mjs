import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createNativeIdentityBoundary } from './native-identity-boundary.mts';
import { createNativeMfaBoundary } from './native-mfa-boundary.mts';
import { generateRecoveryBatch, recoveryDigest } from './native-recovery.mts';

test('lote de oito códigos de recuperação usa 128 bits e hashes distintos', () => {
  const factorId = randomUUID();
  const batch = generateRecoveryBatch(factorId);
  assert.equal(batch.length, 8);
  assert.equal(new Set(batch.map((item) => item.code)).size, 8);
  assert.equal(new Set(batch.map((item) => item.digest)).size, 8);
  for (const { code, digest } of batch) {
    assert.match(code, /^[0-9a-f]{32}$/);
    assert.match(digest, /^[0-9a-f]{64}$/);
    assert.equal(recoveryDigest(factorId, code), digest);
    assert.notEqual(code, digest);
  }
});

test('hash de recuperação é vinculado ao fator e estável para o mesmo código', () => {
  const id = randomUUID();
  const code = generateRecoveryBatch(id)[0].code;
  const digest = recoveryDigest(id, code);
  assert.equal(recoveryDigest(id, code), digest);
  assert.notEqual(recoveryDigest(randomUUID(), code), digest);
  const changed = (code[0] === '0' ? '1' : '0') + code.slice(1);
  assert.notEqual(recoveryDigest(id, changed), digest);
});

test('digest de recuperação permanece compatível com o formato persistido', () => {
  const factorId = '9cdd18c5-1c10-4453-ac5e-7ed082ff8840';
  const code = '0123456789abcdef'.repeat(2);
  assert.equal(
    recoveryDigest(factorId, code),
    '3bad64d59fa4929b4ae3e3bd15154e60218c22cec4cd8dd7846f4bda5e3e82b9',
  );
});

test('recusa entradas malformadas, sem normalização ou truncamento', () => {
  const id = randomUUID();
  const code = 'a'.repeat(32);
  for (const input of [null, 123456, '', code + ' ', ' ' + code, code.toUpperCase()]) {
    assert.equal(recoveryDigest(id, input), null);
  }
  assert.equal(recoveryDigest(id, code + '\n'), null);
  assert.equal(recoveryDigest(id, code.slice(1)), null);
  assert.equal(recoveryDigest(id, 'g'.repeat(32)), null);
});

test('metadado MFA permanece oculto, sem claims e sem acesso de cliente', async () => {
  const original = createNativeIdentityBoundary();
  const boundary = createNativeMfaBoundary();
  assert.equal(original.collections[0].fields.length, 2);
  assert.equal(boundary.collections[0].fields.length, 3);
  assert.equal(boundary.admin.disable, true);
  assert.equal(boundary.graphQL.disable, true);
  assert.equal(boundary.collections[0].endpoints, false);
  const sessions = boundary.collections[0].fields.find((field) => field.name === 'sessions');
  const marker = sessions.fields[0];
  assert.equal(marker.name, 'mfa_factor');
  assert.equal(marker.hidden, true);
  assert.equal(marker.saveToJWT, false);
  for (const check of Object.values(marker.access)) assert.equal(await check({}), false);
  assert.equal(createNativeIdentityBoundary().collections[0].fields.length, 2);
});
