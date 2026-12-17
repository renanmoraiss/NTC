import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createNativeTotpProfile } from './native-totp-profile.mts';

// Public RFC seed and independent test-only HOTP calculation; not a runtime fallback.
const seed = Buffer.from('12345678901234567890', 'ascii');
function hotp(secret, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac.at(-1) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}
const profile = createNativeTotpProfile({
  encode: () => assert.fail('not an enrollment test'),
  generateURI: () => assert.fail('not an enrollment test'),
  verify({ secret, strategy, algorithm, digits, period, token, epoch, epochTolerance }) {
    assert.equal(strategy, 'totp');
    assert.equal(algorithm, 'sha1');
    assert.equal(digits, 6);
    assert.equal(period, 30);
    assert.equal(epochTolerance, 0);
    const timeStep = Math.floor(epoch / period);
    return { valid: hotp(secret, timeStep, digits) === token, timeStep };
  },
});

test('independent HMAC reference reproduces public RFC 4226 and 6238 vectors', () => {
  const hotpVectors = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
  for (const [step, code] of hotpVectors.entries()) assert.equal(hotp(seed, step), code);
  const totpVectors = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ];
  for (const [epoch, code] of totpVectors) {
    assert.equal(hotp(seed, Math.floor(epoch / 30), 8), code);
    assert.equal(profile.matchNativeTotpStep(seed, code.slice(-6), epoch), Math.floor(epoch / 30));
  }
});

test('real HMAC codes exercise window boundaries, replay protection and adjacent collisions', () => {
  assert.equal(profile.matchNativeTotpStep(seed, '287082', 59), 1);
  assert.equal(profile.matchNativeTotpStep(seed, '287082', 60, 0), 1);
  assert.equal(profile.matchNativeTotpStep(seed, '287082', 60, 1), null);
  assert.equal(profile.matchNativeTotpStep(seed, '287082', 90), null);
  assert.equal(profile.matchNativeTotpStep(seed, '359152', 59), null);
  assert.equal(hotp(seed, 910737), '911617');
  assert.equal(hotp(seed, 910738), '911617');
  assert.equal(profile.matchNativeTotpStep(seed, '911617', 910738 * 30), null);
  assert.equal(profile.matchNativeTotpStep(seed, '911617', 910738 * 30, 910737), null);
});

test('malformed verifier responses cannot be interpreted as successful validation', () => {
  for (const result of [null, undefined, {}, { valid: 'false', timeStep: 2 }, { valid: 1, timeStep: 2 }, { valid: true }, { valid: true, timeStep: '2' }]) {
    const broken = createNativeTotpProfile({
      encode: () => '', generateURI: () => '', verify: () => result,
    });
    assert.throws(() => broken.matchNativeTotpStep(seed, '123456', 60), /Resultado TOTP incompatível/);
  }
});
