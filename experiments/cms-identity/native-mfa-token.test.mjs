import assert from 'node:assert/strict';
import test from 'node:test';
import { issueNativeMfaToken } from './native-mfa-token.mts';

const epoch = 1767225600000;
const expires = new Date(epoch + 10000);
const now = () => epoch;

test('uses the smaller of the signer cap and the original session budget', async () => {
  for (const [cap, expected] of [[4, 4], [3600, 9]]) {
    const calls = [];
    const result = await issueNativeMfaToken({
      tokenExpiration: cap,
      async sign(expiration) {
        calls.push(expiration);
        return 'signed-token';
      },
    }, expires, now);
    assert.deepEqual(result, { token: 'signed-token', tokenExpiration: expected });
    assert.deepEqual(calls, [expected]);
  }
});

test('invalid caps and expired or invalid session dates never sign', async () => {
  const sign = async () => assert.fail('unexpected signature');
  for (const cap of [NaN, Infinity, -1, 0, 1.5, '60', undefined, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(issueNativeMfaToken({ tokenExpiration: cap, sign }, expires, now), /Validade/);
  }
  for (const date of [new Date(epoch), new Date(epoch + 1999), new Date(NaN)]) {
    await assert.rejects(issueNativeMfaToken({ tokenExpiration: 60, sign }, date, now), /Sessão expirada/);
  }
});

test('malformed signatures and signing failures never return tokens', async () => {
  for (const token of ['', ' ', 'token\n', 'two tokens', null, undefined, 42]) {
    await assert.rejects(issueNativeMfaToken({ tokenExpiration: 60, sign: async () => token }, expires, now), /Token MFA inválido/);
  }
  const error = new Error('signing failed');
  await assert.rejects(issueNativeMfaToken({ tokenExpiration: 60, sign: async () => { throw error; } }, expires, now), (caught) => caught === error);
});

test('rejects a signature if the original session expires during issuance', async () => {
  let clock = epoch;
  const signer = {
    tokenExpiration: 60,
    async sign(expiration) {
      assert.equal(expiration, 9);
      clock = epoch + 9500;
      return 'signed-token';
    },
  };
  await assert.rejects(issueNativeMfaToken(signer, expires, () => clock), /Sessão expirada/);
});
