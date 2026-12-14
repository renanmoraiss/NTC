import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { decodeMedia, reconcileProofMedia, storeProofMedia } from './media-storage-proof.mjs';

const fixture = async (format = 'png') =>
  sharp({ create: { width: 3, height: 2, channels: 3, background: '#336699' } })
    .toFormat(format)
    .toBuffer();
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const filename = (bytes, extension = 'png', pathHash = 'a'.repeat(64)) =>
  'ntc-' + pathHash + '-' + digest(bytes) + '.' + extension;
function directory(t) {
  const root = mkdtempSync(join(tmpdir(), 'ntc-media-proof-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('decodifica PNG, JPEG e WebP completos com dimensões e digest', async () => {
  for (const format of ['png', 'jpeg', 'webp']) {
    const bytes = await fixture(format);
    const result = await decodeMedia(bytes, 'image/' + format, sharp);
    assert.equal(result.width, 3);
    assert.equal(result.height, 2);
    assert.equal(result.sha256, digest(bytes));
  }
});

test('recusa assinatura incompatível, arquivo truncado e formato não permitido', async () => {
  const bytes = await fixture();
  await assert.rejects(decodeMedia(bytes, 'image/jpeg', sharp));
  await assert.rejects(decodeMedia(bytes.subarray(0, 24), 'image/png', sharp));
  await assert.rejects(decodeMedia(bytes, 'image/gif', sharp));
});

test('gravação exclusiva e repetição preservam bytes originais', async (t) => {
  const root = directory(t);
  const bytes = await fixture();
  const name = filename(bytes);
  assert.equal((await storeProofMedia(root, name, bytes, 'image/png', sharp)).state, 'created');
  assert.equal((await storeProofMedia(root, name, bytes, 'image/png', sharp)).state, 'unchanged');
  assert.deepEqual(readdirSync(root), [name]);
  assert.deepEqual(readFileSync(join(root, name)), bytes);
});

test('concorrência de 16 chamadas não sobrescreve objeto', async (t) => {
  const root = directory(t);
  const bytes = await fixture();
  const name = filename(bytes);
  const results = await Promise.all(
    Array.from({ length: 16 }, () => storeProofMedia(root, name, bytes, 'image/png', sharp)),
  );
  assert.equal(results.filter((item) => item.state === 'created').length, 1);
  assert.equal(results.filter((item) => item.state === 'unchanged').length, 15);
  assert.deepEqual(readdirSync(root), [name]);
});

test('recusa travessia de caminho, identidade incorreta e conteúdo preexistente divergente', async (t) => {
  const root = directory(t);
  const bytes = await fixture();
  const name = filename(bytes);
  await assert.rejects(
    storeProofMedia(root, '../' + name, bytes, 'image/png', sharp),
    /Invalid proof storage name/,
  );
  await assert.rejects(
    storeProofMedia(root, name.replace(digest(bytes), 'b'.repeat(64)), bytes, 'image/png', sharp),
    /identity mismatch/,
  );
  const existing = Buffer.from('different');
  writeFileSync(join(root, name), existing);
  await assert.rejects(
    storeProofMedia(root, name, bytes, 'image/png', sharp),
    /Stored media conflict/,
  );
  assert.deepEqual(readFileSync(join(root, name)), existing);
});

test('falhas antes e depois da promoção mantêm resultado recuperável', async (t) => {
  const root = directory(t);
  const bytes = await fixture();
  const name = filename(bytes);
  await assert.rejects(
    storeProofMedia(root, name, bytes, 'image/png', sharp, 'before-link'),
    /before promotion/,
  );
  assert.deepEqual(readdirSync(root), []);
  await assert.rejects(
    storeProofMedia(root, name, bytes, 'image/png', sharp, 'after-link'),
    /uncertain promotion/,
  );
  assert.deepEqual(reconcileProofMedia(root, []).orphaned, [name]);
  assert.equal((await storeProofMedia(root, name, bytes, 'image/png', sharp)).state, 'unchanged');
});

test('reconciliação distingue ausência, conflito, órfão e staging sem excluir', async (t) => {
  const root = directory(t);
  const bytes = await fixture();
  const names = ['a', 'b', 'c', 'd'].map((letter) => filename(bytes, 'png', letter.repeat(64)));
  const rows = [];
  for (const name of names) {
    const metadata = await storeProofMedia(root, name, bytes, 'image/png', sharp);
    rows.push({ filename: name, ...metadata });
  }
  unlinkSync(join(root, names[1]));
  writeFileSync(join(root, names[2]), 'corrupt');
  writeFileSync(join(root, '.stage-abandoned'), 'partial');
  const before = readdirSync(root).sort();
  assert.deepEqual(reconcileProofMedia(root, rows.slice(0, 3)), {
    verified: [names[0]],
    missing: [names[1]],
    conflicting: [names[2]],
    orphaned: [names[3]],
    unexpected: ['.stage-abandoned'],
  });
  assert.deepEqual(readdirSync(root).sort(), before);
  assert.throws(() => reconcileProofMedia(root, [rows[0], rows[0]]), /duplicate metadata/);
});
