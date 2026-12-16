import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { ingestPrivateMedia, normalizePrivateImage } from './native-private-media.mts';

const actor = { id: 42, role: 'author', status: 'active', assurance: 'mfa' };
const png = await sharp({ create: { width: 2, height: 3, channels: 3, background: '#24789a' } }).png().toBuffer();
const image = await normalizePrivateImage(png);
const input = { title: 'Imagem', alt: 'Descrição', bytes: png };
const prior = { id: 12, title: input.title, alt: input.alt, rights: 'authorized', _status: 'published', mime_type: 'image/png', matching_metadata: true, size: image.bytes.length };
const capacity = { owner_items: 0, owner_bytes: '0', total_items: 0, total_bytes: '0' };
function fixture(options = {}) {
  const calls = [];
  const client = { async query(sql, values) {
    calls.push({ sql, values });
    let rows = [];
    if (sql.includes('FOR UPDATE OF m')) rows = options.prior ?? [];
    if (sql.includes('AS total_items')) rows = options.capacity ?? [capacity];
    if (sql.includes('RETURNING id')) rows = options.created ?? [{ id: 12 }];
    return { rows, rowCount: sql.startsWith('SELECT') ? rows.length : options.fail && sql.includes(options.fail) ? 0 : 1 };
  } };
  return { calls, client };
}

test('normaliza PNG, JPEG orientado e WebP com digest dos bytes finais', async () => {
  const jpeg = await sharp(png).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const webp = await sharp(png).webp().toBuffer();
  for (const [bytes, width, height] of [[png, 2, 3], [jpeg, 3, 2], [webp, 2, 3]]) {
    const result = await normalizePrivateImage(bytes);
    assert.equal(result.width, width);
    assert.equal(result.height, height);
    assert.deepEqual(result.digest, createHash('sha256').update(result.bytes).digest());
    const meta = await sharp(result.bytes).metadata();
    assert.equal(meta.format, 'png');
    for (const field of ['exif', 'icc', 'iptc', 'xmp', 'orientation']) assert.equal(meta[field], undefined);
  }
});

test('recusa formatos, assinaturas e dimensões inválidas', async () => {
  const wide = await sharp({ create: { width: 4097, height: 1, channels: 3, background: '#000' } }).png().toBuffer();
  for (const bytes of [null, 'image', Buffer.alloc(0), Buffer.alloc(5 * 1024 * 1024 + 1), Buffer.from('GIF89a'), Buffer.from('<svg/>'), png.subarray(0, 25), wide]) assert.equal(await normalizePrivateImage(bytes), null);
});

test('nega ator sem MFA e metadados inválidos antes de SQL', async () => {
  const f = fixture();
  assert.equal(await ingestPrivateMedia(f.client, { ...actor, assurance: 'password' }, input), false);
  for (const data of [{ ...input, ownerId: 99 }, { ...input, alt: '' }, { ...input, title: ' leading' }, { ...input, bytes: Buffer.from('bad') }]) assert.equal((await ingestPrivateMedia(f.client, actor, data)).status, 400);
  assert.equal(f.calls.length, 0);
});

test('repetição por proprietário e digest não consome cota; divergência recusa', async () => {
  const f = fixture({ prior: [prior] });
  const result = await ingestPrivateMedia(f.client, actor, input);
  assert.equal(result.status, 200);
  assert.equal(result.body.id, 12);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].values[0], 42);
  assert.deepEqual(f.calls[0].values[1], image.digest);
  assert.equal((await ingestPrivateMedia(fixture({ prior: [{ ...prior, rights: 'restricted' }] }).client, actor, input)).status, 409);
});

test('cotas por proprietário e globais, inclusive bigint, falham fechadas', async () => {
  for (const row of [{ ...capacity, owner_items: 20, total_items: 20 }, { ...capacity, owner_bytes: String(50 * 1024 * 1024), total_bytes: String(50 * 1024 * 1024) }, { ...capacity, total_items: 200 }, { ...capacity, total_bytes: String(256 * 1024 * 1024) }]) {
    const f = fixture({ capacity: [row] });
    assert.deepEqual(await ingestPrivateMedia(f.client, actor, input), { status: 409, body: { error: 'media_quota' } });
    assert.equal(f.calls.length, 2);
  }
  for (const rows of [[], [{ ...capacity, total_bytes: 'invalid' }], [{ ...capacity, owner_items: 1 }]]) {
    const f = fixture({ capacity: rows });
    await assert.rejects(ingestPrivateMedia(f.client, actor, input), /Capacidade/);
    assert.equal(f.calls.length, 2);
  }
});

test('grava metadados, binário e auditoria no mesmo cliente; propaga falhas', async () => {
  const f = fixture();
  const result = await ingestPrivateMedia(f.client, actor, input);
  assert.equal(result.status, 201);
  assert.equal(result.body.sha256, image.digest.toString('hex'));
  assert.deepEqual(f.calls[3].values, [12, 42, image.digest, image.bytes]);
  assert.deepEqual(f.calls[4].values.slice(1), ['media.ingest', 'accepted', 42, 12]);
  for (const fail of ['INSERT INTO public.media', 'INSERT INTO ntc_security.media_blobs', 'INSERT INTO ntc_security.events']) await assert.rejects(ingestPrivateMedia(fixture({ fail }).client, actor, input), /não confirmad/);
  await assert.rejects(ingestPrivateMedia(fixture({ created: [{ id: '12' }] }).client, actor, input), /Registro/);
});
