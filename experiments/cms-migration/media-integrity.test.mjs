import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { auditMedia, detectMime, readAsset } from './media-integrity.mjs';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
const gif = Buffer.from('GIF89a');
const name = 'web/public/images/test.png';
const hash = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const entry = (filename = name, bytes = png) => ({
  filename,
  bytes: bytes.length,
  sha256: hash('sha256', bytes),
});
const ref = (src = '/images/test.png', alt = 'Foto', required = true) => ({
  scope: 'fixture',
  source: 'fixture/0',
  src,
  alt,
  required,
});

test('SHA-256 e Git blob SHA-1 conferidos independentemente, direitos não presumidos', () => {
  const item = {
    ...entry(),
    gitSha: hash('sha1', Buffer.concat([Buffer.from('blob ' + png.length + '\0'), png])),
  };
  const result = auditMedia([item], [ref()], () => png);
  assert.equal(result.integrityPassed, true);
  assert.equal(result.readyForImport, false);
  assert.equal(result.files[0].rights, 'unverified');
  assert.equal(result.files[0].credit, null);
  assert.equal(result.references[0].sha256, item.sha256);
  const { sha256, ...gitOnly } = item;
  assert.equal(auditMedia([gitOnly], [], () => png).files[0].sha256, sha256);
});

test('digest, tamanho e assinatura divergentes impedem aprovação', () => {
  const result = auditMedia([entry()], [ref()], () => gif);
  assert.equal(result.integrityPassed, false);
  assert.ok(result.errors.some((error) => error.code === 'digest-mismatch'));
  assert.ok(result.errors.some((error) => error.code === 'size-mismatch'));
  assert.ok(result.errors.some((error) => error.code === 'signature-mismatch'));
});

test('GIF preservado mas incompatível com CMS; assinatura não é decodificação', () => {
  const result = auditMedia([entry('web/public/images/test.gif', gif)], [], () => gif);
  assert.equal(result.integrityPassed, true);
  assert.equal(result.summary.incompatibleFiles, 1);
  assert.equal(result.files[0].cmsCompatible, false);
  assert.equal(detectMime(Buffer.from('not-an-image')), null);
});

test('duplicatas de conteúdo registradas sem fundir caminhos ou alternativas', () => {
  const result = auditMedia(
    [entry(), entry('web/public/images/other.png')],
    [ref(), ref('/images/other.png', 'Outra descrição')],
    () => png,
  );
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].paths.length, 2);
  assert.equal(result.references[1].alt, 'Outra descrição');
});

test('caminhos inseguros, colisões de caixa e metadados inválidos não são lidos', () => {
  let calls = 0;
  const result = auditMedia(
    [
      entry(),
      entry('web/public/images/TEST.png'),
      entry('web/public/images/../other.png'),
      { ...entry('web/public/images/other.png'), sha256: 'bad' },
    ],
    [],
    () => {
      calls++;
      return png;
    },
  );
  assert.equal(calls, 1);
  assert.equal(result.errors.length, 3);
});

test('referências históricas ausentes são pendências, não perda confirmada', () => {
  const result = auditMedia(
    [entry()],
    [ref('/images/archive.webp', null, false), ref('/images/test.png', 'null')],
    () => png,
  );
  assert.equal(result.integrityPassed, true);
  assert.equal(result.references[0].status, 'not-verified');
  assert.equal(result.summary.altReviewReferences, 2);
  const required = auditMedia([entry()], [ref('/images/archive.webp')], () => png);
  assert.equal(required.integrityPassed, false);
});

test('leitura binária real e arquivo ausente em diretório temporário', () => {
  const root = mkdtempSync(join(tmpdir(), 'ntc-media-'));
  try {
    mkdirSync(join(root, 'web/public/images'), { recursive: true });
    writeFileSync(join(root, name), png);
    const result = auditMedia([entry()], [ref()], (path) => readAsset(root, path));
    assert.equal(result.integrityPassed, true);
    assert.throws(() => readAsset(root, 'web/public/images/../secret.png'), /invalid-path/);
    const missing = auditMedia([entry('web/public/images/missing.png')], [], (path) =>
      readAsset(root, path),
    );
    assert.deepEqual(missing.errors, [
      { code: 'missing-file', filename: 'web/public/images/missing.png' },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
