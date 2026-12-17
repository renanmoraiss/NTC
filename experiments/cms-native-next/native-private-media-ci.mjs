import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { readNativeNextMfaContext } from './native-next-environment.mts';
import { ingestPrivateMedia, normalizePrivateImage } from './native-private-media.mts';

const tokenOf = (cookie) => cookie.slice(cookie.indexOf('=') + 1);

export async function provePrivateMedia({ payload, authority, sessions }) {
  const pool = payload.db.pool;
  const service = createNativeMfaService(authority, readNativeNextMfaContext());
  const store = (cookie, input) =>
    service.authorize(tokenOf(cookie), 'media.ingest', undefined, (client, actor) =>
      ingestPrivateMedia(client, actor, input),
    );
  const count = async (table) => {
    const query = table === 'metadata' ? 'public.media' : 'ntc_security.media_blobs';
    const result = await pool.query('SELECT count(*)::int AS n FROM ' + query);
    return result.rows[0].n;
  };
  const image = (width, height) =>
    sharp({ create: { width, height, channels: 3, background: '#24789a' } });
  let stage = 'normalização e limites de imagens';
  try {
    assert.equal(await count('metadata'), 0);
    assert.equal(await count('blobs'), 0);
    const png = await image(2, 3).png().toBuffer();
    const jpeg = await image(2, 3).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const webp = await image(2, 3).webp().toBuffer();
    const converted = await normalizePrivateImage(jpeg);
    assert.ok(converted);
    assert.equal(converted.width, 3);
    assert.equal(converted.height, 2);
    const metadata = await sharp(converted.bytes).metadata();
    assert.equal(metadata.format, 'png');
    for (const field of ['exif', 'icc', 'iptc', 'xmp', 'orientation']) {
      assert.equal(metadata[field], undefined);
    }
    for (const valid of [png, webp]) {
      const normalized = await normalizePrivateImage(valid);
      assert.ok(normalized);
      assert.equal(normalized.width, 2);
      assert.equal(normalized.height, 3);
      const digest = createHash('sha256').update(normalized.bytes).digest();
      assert.deepEqual(normalized.digest, digest);
    }
    const wide = await image(4097, 1).png().toBuffer();
    const largePixels = await image(2001, 2000).png().toBuffer();
    for (const invalid of [
      Buffer.alloc(0),
      Buffer.alloc(5 * 1024 * 1024 + 1),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      Buffer.from('GIF89a'),
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      png.subarray(0, 25),
      wide,
      largePixels,
      'imagem',
    ]) {
      assert.equal(await normalizePrivateImage(invalid), null);
    }
    const input = { title: 'Mídia privada sintética', alt: 'Alternativa sintética', bytes: png };

    stage = 'autorização e recusa de metadados inválidos';
    assert.equal(await store(sessions.password, input), false);
    for (const invalid of [
      { ...input, ownerId: sessions.owners.editor },
      { ...input, rights: 'authorized' },
      { ...input, filename: '../imagem.png' },
      { ...input, alt: '' },
      { ...input, bytes: Buffer.from('arquivo inválido') },
    ]) {
      assert.deepEqual(await store(sessions.author, invalid), {
        status: 400,
        body: { error: 'invalid_media' },
      });
    }
    assert.equal(await count('metadata'), 0);
    assert.equal(await count('blobs'), 0);

    stage = 'rollback da trilha de auditoria';
    const failAudit = async (client, actor) => {
      await client.query("SET LOCAL ntc.audit_probe_failure = 'on'");
      return ingestPrivateMedia(client, actor, input);
    };
    await assert.rejects(
      service.authorize(tokenOf(sessions.author), 'media.ingest', undefined, failAudit),
      { code: 'P0001' },
    );
    assert.equal(await count('metadata'), 0);
    assert.equal(await count('blobs'), 0);

    stage = 'concorrência, repetição e separação por proprietário';
    const attempts = await Promise.all(
      Array.from({ length: 4 }, () => store(sessions.author, input)),
    );
    assert.deepEqual(attempts.map((item) => item.status).sort(), [200, 200, 200, 201]);
    const saved = attempts.find((item) => item.status === 201).body;
    assert.ok(attempts.every((item) => item.body.id === saved.id));
    for (const item of attempts) assert.deepEqual(item.body, saved);
    assert.equal(saved.status, 'published');
    assert.equal(saved.rights, 'authorized');
    assert.equal(saved.mimeType, 'image/png');
    assert.equal(await count('metadata'), 1);
    assert.equal(await count('blobs'), 1);
    const conflict = await store(sessions.author, { ...input, title: 'Título diferente' });
    assert.deepEqual(conflict, { status: 409, body: { error: 'conflict' } });
    const foreign = await store(sessions.editor, input);
    assert.equal(foreign.status, 201);
    assert.notEqual(foreign.body.id, saved.id);
    assert.equal(foreign.body.sha256, saved.sha256);

    stage = 'releitura independente e integridade';
    const rows = await pool.query(
      `SELECT m.id, m.owner_id, m.rights, m._status, m.filename,
        m.mime_type, b.bytes, encode(b.digest, 'hex') AS sha256
      FROM public.media m JOIN ntc_security.media_blobs b ON m.id = b.media_id
      ORDER BY m.id`,
    );
    assert.equal(rows.rowCount, 2);
    assert.deepEqual(
      new Set(rows.rows.map((row) => row.owner_id)),
      new Set([sessions.owners.author, sessions.owners.editor]),
    );
    for (const row of rows.rows) {
      assert.equal(row.rights, 'authorized');
      assert.equal(row._status, 'published');
      assert.equal(row.mime_type, 'image/png');
      assert.match(row.filename, /^[a-f0-9-]{36}\.png$/);
      assert.equal(row.bytes.length, saved.size);
      assert.equal(row.sha256, saved.sha256);
      assert.equal(createHash('sha256').update(row.bytes).digest('hex'), saved.sha256);
    }
    for (const sql of [
      'UPDATE ntc_security.media_blobs SET bytes = bytes',
      'DELETE FROM ntc_security.media_blobs',
      'TRUNCATE ntc_security.media_blobs',
    ]) {
      await assert.rejects(pool.query(sql), { code: '42501' });
    }
    const insertBlob = `INSERT INTO ntc_security.media_blobs (media_id, owner_id, digest, bytes)
      VALUES ($1, $2, $3, $4)`;
    const invalidBytes = Buffer.from('inválido');
    await assert.rejects(
      pool.query(insertBlob, [saved.id, sessions.owners.author, Buffer.alloc(32), invalidBytes]),
      { code: '23514' },
    );
    console.log('OK: mídia privada normalizada, concorrência, isolamento, integridade e rollback.');
  } catch (error) {
    console.error('Falha na prova de mídia privada: ' + stage);
    throw error;
  } finally {
    // Somente registros sintéticos desta prova; não se oferece exclusão pelo runtime.
    await pool.query(
      'DELETE FROM public.media WHERE id IN (SELECT media_id FROM ntc_security.media_blobs)',
    );
    assert.equal(await count('metadata'), 0);
    assert.equal(await count('blobs'), 0);
  }
}
