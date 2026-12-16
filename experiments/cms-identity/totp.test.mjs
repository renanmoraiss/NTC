import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createTotpSecret,
  decodeTotpSecret,
  encodeTotpSecret,
  hotp,
  matchTotpTimeStep,
  totpTimeStep,
} from './totp.mts';

// Vetores públicos de teste das RFCs, jamais credenciais reais.
const fixture = Buffer.from('12345678901234567890', 'ascii');
const hotpVectors = [
  '755224',
  '287082',
  '359152',
  '969429',
  '338314',
  '254676',
  '287922',
  '162583',
  '399871',
  '520489',
];
for (const [counter, expected] of hotpVectors.entries()) {
  test('RFC 4226 apêndice D, contador ' + counter, () => {
    assert.equal(hotp(fixture, BigInt(counter)), expected);
  });
}

const seeds = [
  ['sha1', fixture],
  ['sha256', Buffer.from('12345678901234567890123456789012', 'ascii')],
  ['sha512', Buffer.from('1234567890'.repeat(6) + '1234', 'ascii')],
];
const totpVectors = [
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826'],
];
for (const [seconds, ...expected] of totpVectors) {
  for (const [index, [algorithm, secret]] of seeds.entries()) {
    test('RFC 6238 apêndice B, ' + algorithm + ' em ' + seconds, () => {
      assert.equal(hotp(secret, totpTimeStep(seconds * 1000), algorithm, 8), expected[index]);
    });
  }
}

test('Base32 conhecido e reversível para o segredo de 160 bits', () => {
  const encoded = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(encodeTotpSecret(fixture), encoded);
  assert.deepEqual(decodeTotpSecret(encoded), fixture);
});

test('segredos aleatórios independentes e roundtrip Base32', () => {
  const values = Array.from({ length: 128 }, () => createTotpSecret());
  assert.equal(new Set(values.map(encodeTotpSecret)).size, values.length);
  for (const value of values) {
    assert.equal(value.length, 20);
    assert.deepEqual(decodeTotpSecret(encodeTotpSecret(value)), value);
  }
});

test('Base32 preserva bytes zero e todos os bits ligados', () => {
  for (const byte of [0, 255]) {
    const value = Buffer.alloc(20, byte);
    assert.deepEqual(decodeTotpSecret(encodeTotpSecret(value)), value);
  }
});

for (const invalid of [
  null,
  123,
  '',
  'A'.repeat(31),
  'A'.repeat(33),
  'a'.repeat(32),
  '0'.repeat(32),
  'A'.repeat(31) + '=',
  'A'.repeat(32) + '\n',
]) {
  test('rejeita Base32 inválido: ' + typeof invalid + ':' + String(invalid).length, () => {
    assert.throws(() => decodeTotpSecret(invalid), /Formato de segredo TOTP inválido/);
  });
}

test('limites do contador e precisão de 64 bits', () => {
  assert.equal(totpTimeStep(0), 0n);
  assert.equal(totpTimeStep(29999), 0n);
  assert.equal(totpTimeStep(30000), 1n);
  assert.equal(totpTimeStep(60000), 2n);
  assert.equal(totpTimeStep(4294967296 * 30000), 4294967296n);
  assert.match(hotp(fixture, (1n << 64n) - 1n), /^[0-9]{6}$/);
  for (const value of [-1n, 1n << 64n, 1, '1']) {
    assert.throws(() => hotp(fixture, value), /Contador OTP inválido/);
  }
});

test('rejeita tempo não inteiro, negativo ou fora da faixa segura', () => {
  for (const value of [-1, NaN, Infinity, 1.5, '30000', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => totpTimeStep(value), /Tempo TOTP inválido/);
  }
});

test('rejeita algoritmo, segredo e quantidade de dígitos não autorizados', () => {
  for (const value of [null, '12345678901234567890', Buffer.alloc(19), Buffer.alloc(21)]) {
    assert.throws(() => hotp(value, 0n), /Segredo ou algoritmo OTP inválido/);
    assert.throws(() => encodeTotpSecret(value), /Segredo ou algoritmo OTP inválido/);
  }
  assert.throws(() => hotp(fixture, 0n, 'md5'), /Segredo ou algoritmo OTP inválido/);
  assert.throws(() => hotp(fixture, 0n, 'sha256'), /Segredo ou algoritmo OTP inválido/);
  assert.throws(() => hotp(fixture, 0n, 'sha1', 5), /Quantidade de dígitos OTP inválida/);
});

test('janela fixa de três períodos e negação fora da janela', () => {
  const now = 5 * 30000;
  for (const counter of [4n, 5n, 6n]) {
    assert.equal(matchTotpTimeStep(fixture, hotp(fixture, counter), now), counter);
  }
  for (const counter of [3n, 7n]) {
    assert.equal(matchTotpTimeStep(fixture, hotp(fixture, counter), now), null);
  }
  assert.equal(matchTotpTimeStep(fixture, hotp(fixture, 0n), 0), 0n);
});

test('verificação preserva zero à esquerda e rejeita formatos não canônicos', () => {
  assert.equal(matchTotpTimeStep(fixture, '081804', 1111111109000), 37037036n);
  for (const value of [81804, '81804', '081804\n', ' 81804', '０８１８０４', '08180a', null]) {
    assert.equal(matchTotpTimeStep(fixture, value, 1111111109000), null);
  }
});

test('nega coincidência ambígua em dois contadores da janela', () => {
  assert.equal(hotp(fixture, 910737n), '911617');
  assert.equal(hotp(fixture, 910738n), '911617');
  assert.equal(matchTotpTimeStep(fixture, '911617', 910737 * 30000), null);
});

test('primitiva não consome código nem promete prevenção de replay', () => {
  const now = 30000;
  const code = hotp(fixture, 1n);
  assert.equal(matchTotpTimeStep(fixture, code, now), 1n);
  assert.equal(matchTotpTimeStep(fixture, code, now), 1n);
});
