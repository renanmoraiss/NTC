import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSync, ScureBase32Plugin, verifySync } from 'otplib';
import { matchNativeTotpStep, nativeTotpUri } from './native-totp.mjs';
import * as typed from './native-totp.mts';

const seed = Buffer.from('12345678901234567890', 'ascii');
const base = { secret: seed, algorithm: 'sha1', digits: 6, period: 30 };

test('biblioteca fixada reproduz os dez vetores HOTP RFC 4226', () => {
  const expected = [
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
  for (const [counter, code] of expected.entries()) {
    const options = { ...base, strategy: 'hotp', counter };
    assert.equal(generateSync(options), code);
    assert.equal(verifySync({ ...options, token: code }).valid, true);
  }
});

test('biblioteca fixada reproduz os seis vetores TOTP SHA1 RFC 6238', () => {
  const vectors = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ];
  for (const [epoch, code] of vectors) {
    const options = { ...base, digits: 8, epoch };
    assert.equal(generateSync(options), code);
    const result = verifySync({ ...options, token: code });
    assert.equal(result.valid, true);
    assert.equal(result.timeStep, Math.floor(epoch / 30));
  }
});

test('perfil de seis dígitos preserva zero inicial e janela anterior', () => {
  assert.equal(matchNativeTotpStep(seed, '081804', 1111111109), 37037036);
  assert.equal(matchNativeTotpStep(seed, '287082', 59), 1);
  assert.equal(matchNativeTotpStep(seed, '287082', 60), 1);
  assert.equal(matchNativeTotpStep(seed, '287082', 90), null);
  assert.equal(matchNativeTotpStep(seed, '359152', 59), null);
});

test('high-water mark recusa o mesmo passo, anteriores e relógio regressivo', () => {
  assert.equal(matchNativeTotpStep(seed, '287082', 59, 0), 1);
  assert.equal(matchNativeTotpStep(seed, '287082', 59, 1), null);
  assert.equal(matchNativeTotpStep(seed, '287082', 60, 2), null);
  assert.equal(matchNativeTotpStep(seed, '287082', 59, 100), null);
});

test('coincidência entre passos adjacentes é recusada antes do high-water mark', () => {
  // Vetor sintético calculado independentemente a partir da chave pública do RFC.
  const epoch = 910738 * 30;
  assert.equal(generateSync({ ...base, epoch: epoch - 30 }), '911617');
  assert.equal(generateSync({ ...base, epoch }), '911617');
  assert.equal(matchNativeTotpStep(seed, '911617', epoch), null);
  assert.equal(matchNativeTotpStep(seed, '911617', epoch, 910737), null);
});

test('não aceita códigos numéricos, espaços, quebras ou dígitos não ASCII', () => {
  for (const code of [287082, null, '28708', '287082\n', ' 287082', '２８７０８２']) {
    assert.equal(matchNativeTotpStep(seed, code, 59), null);
  }
});

test('recusa estado e relógio inválidos', () => {
  for (const epoch of [-1, 1.5, NaN, Infinity, '59']) {
    assert.throws(() => matchNativeTotpStep(seed, '287082', epoch));
  }
  assert.throws(() => matchNativeTotpStep(seed, '287082', 59, -1));
  assert.throws(() => matchNativeTotpStep(Buffer.alloc(19), '287082', 59));
});

test('URI de inscrição representa exatamente o segredo binário e perfil fixo', () => {
  const uri = new URL(nativeTotpUri(seed, 42));
  assert.equal(uri.protocol, 'otpauth:');
  assert.equal(uri.hostname, 'totp');
  assert.equal(uri.searchParams.get('issuer'), 'NTC UNIFEI');
  const decoded = new ScureBase32Plugin().decode(uri.searchParams.get('secret'));
  assert.deepEqual(Buffer.from(decoded), seed);
  assert.equal(uri.searchParams.get('algorithm') ?? 'SHA1', 'SHA1');
  assert.equal(uri.searchParams.get('digits') ?? '6', '6');
  assert.equal(uri.searchParams.get('period') ?? '30', '30');
});

test('legacy TOTP facade preserves the typed library adapter', () => {
  assert.equal(matchNativeTotpStep, typed.matchNativeTotpStep);
  assert.equal(nativeTotpUri, typed.nativeTotpUri);
});
