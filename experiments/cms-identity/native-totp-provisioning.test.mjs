import assert from 'node:assert/strict';
import test from 'node:test';
import { createSecretKey, randomUUID } from 'node:crypto';
import { openNativeTotpSeed } from './native-totp-envelope.mts';
import { prepareNativeTotpEnrollment } from './native-totp-provisioning.mts';

const context = {
  key: createSecretKey(Buffer.alloc(32, 7)), keyId: 'test', scope: randomUUID(),
  accountId: 42, factorId: randomUUID(),
};

test('provisioning seals the same seed and clears the plaintext before returning', () => {
  let captured;
  let expected;
  const result = prepareNativeTotpEnrollment(context, (seed, accountId) => {
    assert.equal(accountId, 42);
    assert.equal(seed.length, 20);
    captured = seed;
    expected = Buffer.from(seed);
    return 'synthetic-uri';
  });
  assert.equal(result.uri, 'synthetic-uri');
  assert.deepEqual(captured, Buffer.alloc(20));
  assert.deepEqual(openNativeTotpSeed(result.envelope, context), expected);
  assert.throws(() => openNativeTotpSeed(result.envelope, { ...context, accountId: 43 }));
  expected.fill(0);
});

test('profile failure or malformed URI clears the seed without returning enrollment', () => {
  for (const value of ['', 'bad uri', null, 42, new Error('profile failed')]) {
    let captured;
    assert.throws(() => prepareNativeTotpEnrollment(context, (seed) => {
      captured = seed;
      if (value instanceof Error) throw value;
      return value;
    }));
    assert.deepEqual(captured, Buffer.alloc(20));
  }
});

test('invalid encryption context never calls the profile', () => {
  assert.throws(() => prepareNativeTotpEnrollment({ ...context, accountId: 0 }, () => {
    assert.fail('profile must not run');
  }), /Envelope/);
});
