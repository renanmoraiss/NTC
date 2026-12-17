import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { insertSecurityEvent } from '../cms-identity/native-security-events.mts';
import { ingestPrivateMedia, normalizePrivateImage } from './native-private-media.mts';

const actor = { id: 7, role: 'author', status: 'active', assurance: 'mfa' };
const bytes = await sharp({ create: { width: 2, height: 3, channels: 3, background: '#24789a' } })
  .png()
  .toBuffer();
const input = { title: 'Imagem sintética', alt: 'Alternativa', bytes };
const normalized = await normalizePrivateImage(bytes);
assert.ok(normalized);
const empty = { rowCount: 0, rows: [] };
const one = (row) => ({ rowCount: 1, rows: [row] });
const capacity = { total_items: 0, total_bytes: '0', owner_items: 0, owner_bytes: '0' };

function fixture(...results) {
  const calls = [];
  const client = {
    async query(sql, values) {
      const result = results[calls.length];
      calls.push({ sql, values });
      assert.ok(result, 'Consulta adicional inesperada');
      return result;
    },
  };
  return { client, calls };
}

test('repetição preserva o identificador e o digest antes de consultar a cota', async () => {
  const stored = {
    id: 15,
    title: input.title,
    alt: input.alt,
    rights: 'authorized',
    _status: 'published',
    mime_type: 'image/png',
    matching_metadata: true,
    size: normalized.bytes.length,
  };
  const { client, calls } = fixture(one(stored));
  assert.deepEqual(await ingestPrivateMedia(client, actor, input), {
    status: 200,
    body: {
      id: stored.id,
      status: 'published',
      rights: 'authorized',
      mimeType: 'image/png',
      width: 2,
      height: 3,
      size: normalized.bytes.length,
      sha256: normalized.digest.toString('hex'),
    },
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /FOR UPDATE OF m/);
  assert.deepEqual(calls[0].values, [actor.id, normalized.digest, 2, 3, normalized.bytes.length]);

  const invalid = fixture(one({ ...stored, id: '15' }));
  await assert.rejects(
    ingestPrivateMedia(invalid.client, actor, input),
    /Identidade de mídia incompatível/,
  );
  assert.equal(invalid.calls.length, 1);
});

test('cota rejeita resultados SQL inválidos ou que excedem os limites', async () => {
  for (const usage of [
    one({ ...capacity, owner_bytes: '1.5' }),
    one({ ...capacity, total_bytes: null }),
    one({ ...capacity, owner_items: '1' }),
    { rowCount: 1, rows: [] },
  ]) {
    const { client, calls } = fixture(empty, usage);
    await assert.rejects(ingestPrivateMedia(client, actor, input), /Cota de mídia incompatível/);
    assert.equal(calls.length, 2);
  }

  for (const usage of [
    { ...capacity, owner_items: 20 },
    { ...capacity, total_items: 200 },
    { ...capacity, owner_bytes: String(50 * 1024 * 1024 - normalized.bytes.length + 1) },
    { ...capacity, total_bytes: '9007199254740993' },
  ]) {
    const { client, calls } = fixture(empty, one(usage));
    assert.deepEqual(await ingestPrivateMedia(client, actor, input), {
      status: 409,
      body: { error: 'media_quota' },
    });
    assert.equal(calls.length, 2);
  }
});

test('grava metadados, binário e auditoria em ordem quando o total atinge a cota exata', async () => {
  const available = String(50 * 1024 * 1024 - normalized.bytes.length);
  const usage = {
    ...capacity,
    owner_items: 1,
    total_items: 1,
    owner_bytes: available,
    total_bytes: available,
  };
  const { client, calls } = fixture(empty, one(usage), one({ id: 15 }), one({}), one({}));
  const result = await ingestPrivateMedia(client, actor, input);
  assert.equal(result.status, 201);
  assert.equal(result.body.id, 15);
  assert.equal(result.body.sha256, normalized.digest.toString('hex'));
  assert.match(calls[2].sql, /INSERT INTO public.media/);
  assert.match(calls[2].values[3], /^[a-f0-9-]{36}\.png$/);
  assert.match(calls[3].sql, /INSERT INTO ntc_security.media_blobs/);
  assert.deepEqual(calls[3].values, [15, actor.id, normalized.digest, normalized.bytes]);
  assert.equal(calls[4].sql, insertSecurityEvent);
  assert.deepEqual(calls[4].values.slice(1), ['media.ingest', 'accepted', actor.id, 15]);
});

test('gravação interrompe antes do binário ou da auditoria se a confirmação falha', async () => {
  const missingId = fixture(empty, one(capacity), one({ id: '15' }));
  await assert.rejects(
    ingestPrivateMedia(missingId.client, actor, input),
    /Registro de mídia não confirmado/,
  );
  assert.equal(missingId.calls.length, 3);

  const missingBlob = fixture(empty, one(capacity), one({ id: 15 }), empty);
  await assert.rejects(
    ingestPrivateMedia(missingBlob.client, actor, input),
    /Binário de mídia não confirmado/,
  );
  assert.equal(missingBlob.calls.length, 4);
});
