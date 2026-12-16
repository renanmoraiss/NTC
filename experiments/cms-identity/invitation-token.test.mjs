import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInvitationToken, invitationVerifier } from './invitation-token.mts';

test('gera 32 bytes aleatórios e verificador SHA-256 hexadecimal', () => {
  const { token, verifier } = createInvitationToken();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.match(verifier, /^[0-9a-f]{64}$/);
  assert.equal(verifier, invitationVerifier(token));
});

test('hash de bytes decodificados, compatível com PostgreSQL', () => {
  assert.equal(
    invitationVerifier('00'.repeat(32)),
    '66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925',
  );
});

test('emissões independentes não reutilizam token ou verificador', () => {
  const tokens = Array.from({ length: 128 }, () => createInvitationToken());
  assert.equal(new Set(tokens.map(({ token }) => token)).size, 128);
  assert.equal(new Set(tokens.map(({ verifier }) => verifier)).size, 128);
});

for (const invalid of [
  null,
  undefined,
  123,
  '',
  'a'.repeat(63),
  'a'.repeat(65),
  'G'.repeat(64),
  'A'.repeat(64),
  'a'.repeat(64) + '\n',
]) {
  test('rejeita formato inválido: ' + typeof invalid + ':' + String(invalid).length, () => {
    assert.throws(() => invitationVerifier(invalid), /Token de convite inválido/);
  });
}
