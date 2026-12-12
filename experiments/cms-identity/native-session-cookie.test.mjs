import assert from 'node:assert/strict';
import test from 'node:test';
import { cookiePrefix, readSessionCookie } from './native-session-cookie.mjs';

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
