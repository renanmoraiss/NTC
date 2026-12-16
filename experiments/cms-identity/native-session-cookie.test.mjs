import assert from 'node:assert/strict';
import test from 'node:test';
import { cookiePrefix, readSessionCookie } from './native-session-cookie.mts';

const name = cookiePrefix + '-token';
const token = 'abc.DEF_123.xyz-456';
const cookie = name + '=' + token;

test('extrai somente o cookie nativo inequívoco, sem autenticar o JWT', () => {
  assert.equal(readSessionCookie(cookie), token);
  assert.equal(readSessionCookie('other=1; ' + cookie + '; another=2'), token);
});

for (const [label, header] of [
  ['ausente', null],
  ['nome diferente', 'other=' + token],
  ['nome semelhante', name + '-other=' + token],
  ['vazio', name + '='],
  ['sem valor', name],
  ['formato inválido', name + '=invalid'],
  ['codificado', name + '=abc%2EDEF%2Exyz'],
  ['duplicado idêntico', cookie + '; ' + cookie],
  ['duplicado diferente', cookie + '; ' + name + '=a.b.c'],
  ['duplicado vazio', cookie + '; ' + name + '='],
  ['vírgula ambígua', cookie + ', ' + cookie],
  ['limite de tamanho', cookie + '; other=' + 'x'.repeat(8192)],
]) {
  test('recusa cookie ' + label, () => {
    assert.equal(readSessionCookie(header), null);
  });
}

test('recusa valores não textuais sem coerção e mantém o limite exato', () => {
  for (const header of [undefined, 123, true, {}, [], new String(cookie)])
    assert.equal(readSessionCookie(header), null);
  const exact = cookie + '; other=' + 'x'.repeat(8192 - cookie.length - '; other='.length);
  assert.equal(exact.length, 8192);
  assert.equal(readSessionCookie(exact), token);
  assert.equal(readSessionCookie(exact + 'x'), null);
});
