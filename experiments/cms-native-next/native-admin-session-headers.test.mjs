import assert from 'node:assert/strict';
import test from 'node:test';
import { readNativeAdminToken } from './native-admin-session-headers.mts';

const origin = 'http://127.0.0.1:3201';
const token = 'abc.def.ghi';
const base = { host: '127.0.0.1:3201', cookie: 'ntc-native-ci-token=' + token };
const read = (changes = {}) => readNativeAdminToken(new Headers({ ...base, ...changes }), origin);

test('aceita host local, origem ausente ou correta e proxies compatíveis', () => {
  assert.equal(read(), token);
  assert.equal(read({ origin, 'x-forwarded-host': base.host, 'x-forwarded-proto': 'http', 'x-forwarded-port': '3201' }), token);
  assert.equal(read({ 'sec-fetch-site': 'same-origin' }), token);
});

test('recusa origem, host, proxies, autorização e overrides divergentes', () => {
  for (const headers of [{ host: 'evil.example' }, { origin: 'https://example.com' }, { forwarded: '' }, { authorization: '' }, { 'x-http-method-override': '' }, { 'x-payload-http-method-override': '' }, { 'sec-fetch-site': 'cross-site' }, { 'x-forwarded-host': 'evil.example' }, { 'x-forwarded-proto': 'https' }, { 'x-forwarded-port': '443' }]) assert.equal(read(headers), null);
});

test('cookie ausente, duplicado ou malformado não chega à autoridade', () => {
  for (const cookie of ['', 'other=abc.def.ghi', base.cookie + '; ' + base.cookie, base.cookie + ', other=x', 'ntc-native-ci-token=not.jwt', 'ntc-native-ci-token=abc.def.ghi%20', 'x=' + 'a'.repeat(8193)]) assert.equal(read({ cookie }), null);
  assert.equal(read({ cookie: 'other=x; ' + base.cookie }), token);
});
