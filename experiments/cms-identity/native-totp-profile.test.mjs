import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeTotpProfile } from './native-totp-profile.mts';

const seed = Buffer.from('12345678901234567890', 'ascii');
function fixture(steps = []) {
  const calls = [];
  const profile = createNativeTotpProfile({
    encode(value) {
      assert.equal(value, seed);
      return 'fixture-encoded';
    },
    generateURI(options) {
      calls.push(options);
      return 'fixture-uri';
    },
    verify(options) {
      calls.push(options);
      const step = options.epoch / 30;
      return { valid: steps.includes(step), timeStep: step };
    },
  });
  return { profile, calls };
}

test('fixed enrollment profile passes the encoded seed only to the URI library', () => {
  const { profile, calls } = fixture();
  assert.equal(profile.nativeTotpUri(seed, 42), 'fixture-uri');
  assert.deepEqual(calls, [{
    secret: 'fixture-encoded', strategy: 'totp', algorithm: 'sha1', digits: 6,
    period: 30, issuer: 'NTC UNIFEI', label: 'Conta 42',
  }]);
  for (const id of [0, -1, 1.5, '42', 2147483648]) {
    assert.throws(() => profile.nativeTotpUri(seed, id), /Conta TOTP inválida/);
  }
  assert.equal(calls.length, 1);
});

test('checks exactly current and previous step with zero library tolerance', () => {
  const { profile, calls } = fixture([1]);
  assert.equal(profile.matchNativeTotpStep(seed, '001234', 60), 1);
  assert.deepEqual(calls.map(({ epoch }) => epoch), [60, 30]);
  for (const call of calls) {
    assert.deepEqual(call, {
      secret: seed, strategy: 'totp', algorithm: 'sha1', digits: 6,
      period: 30, token: '001234', epoch: call.epoch, epochTolerance: 0,
    });
  }
  const first = fixture([0]);
  assert.equal(first.profile.matchNativeTotpStep(seed, '001234', 0), 0);
  assert.equal(first.calls.length, 1);
});

test('rejects collisions before applying replay protection and rejects older steps', () => {
  const collision = fixture([1, 2]);
  assert.equal(collision.profile.matchNativeTotpStep(seed, '001234', 60, 1), null);
  assert.equal(collision.calls.length, 2);
  const { profile } = fixture([1]);
  assert.equal(profile.matchNativeTotpStep(seed, '001234', 60, 0), 1);
  assert.equal(profile.matchNativeTotpStep(seed, '001234', 60, 1), null);
  assert.equal(profile.matchNativeTotpStep(seed, '001234', 60, 2), null);
  assert.equal(profile.matchNativeTotpStep(seed, '001234', 90), null);
});

test('invalid inputs never reach verification', () => {
  const { profile, calls } = fixture();
  for (const code of [123456, '12345', '123456\n', '１２３４５６', null]) {
    assert.equal(profile.matchNativeTotpStep(seed, code, 60), null);
  }
  for (const epoch of [-1, '60', Infinity, NaN, 1.5, 253402300800]) {
    assert.throws(() => profile.matchNativeTotpStep(seed, '123456', epoch), /Relógio/);
  }
  for (const step of [-1, '1', Infinity, NaN, 1.5]) {
    assert.throws(() => profile.matchNativeTotpStep(seed, '123456', 60, step), /Relógio/);
  }
  assert.throws(() => profile.matchNativeTotpStep(Buffer.alloc(19), '123456', 60), /Fator TOTP/);
  assert.equal(calls.length, 0);
});

test('inconsistent library step is rejected, never reported as valid', () => {
  const profile = createNativeTotpProfile({
    encode: () => '', generateURI: () => '',
    verify: () => ({ valid: true, timeStep: 99 }),
  });
  assert.throws(() => profile.matchNativeTotpStep(seed, '123456', 60), /Resultado TOTP incompatível/);
});
