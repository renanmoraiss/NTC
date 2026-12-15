import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';

const path = '/api/ntc/admin/media/upload';
const mediaTitle = 'Imagem privada via HTTP';
const mediaAlt = 'Alternativa sintética via HTTP';
const titleHeader = 'X-NTC-Media-Title';
const altHeader = 'X-NTC-Media-Alt';

export async function provePrivateUpload({ payload, request, sessions }) {
  const pool = payload.db.pool;
  const bytes = await sharp(randomBytes(64 * 64 * 3), {
    raw: { width: 64, height: 64, channels: 3 },
  })
    .png()
    .toBuffer();
  assert.ok(bytes.length > 4096);
  const headers = {
    'Content-Type': 'application/octet-stream',
    [titleHeader]: encodeURIComponent(mediaTitle),
    [altHeader]: encodeURIComponent(mediaAlt),
  };
  const post = (cookie, raw = bytes, extra = {}) =>
    request(path, {
      raw,
      headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}), ...extra },
    });
  const seeded = [];
  let stage = 'validação de transporte e sessão';
  try {
    assert.equal((await post(null)).status, 401);
    assert.equal((await post(sessions.password)).status, 403);
    for (const [extra, status] of [
      [{ Origin: 'https://example.invalid' }, 403],
      [{ Authorization: 'Bearer synthetic-invalid' }, 403],
      [{ 'Content-Type': 'application/json' }, 415],
      [{ 'Content-Encoding': 'gzip' }, 415],
      [{ [titleHeader]: '%' }, 400],
      [{ [altHeader]: '' }, 400],
    ]) {
      assert.equal((await post(sessions.author, bytes, extra)).status, status);
    }
    const oversized = await post(sessions.author, Buffer.alloc(5 * 1024 * 1024 + 1));
    assert.equal(oversized.status, 413);
    assert.equal((await post(sessions.author, Buffer.from('arquivo inválido'))).status, 400);
    const denied = await request(path, { method: 'GET', headers: { Cookie: sessions.author } });
    assert.equal(denied.status, 404);
    const empty = await pool.query('SELECT count(*)::int AS n FROM ntc_security.media_blobs');
    assert.equal(empty.rows[0].n, 0);

    stage = 'upload real, repetição e disponibilidade imediata';
    const created = await post(sessions.author);
    assert.equal(created.status, 201);
    assert.match(created.headers['cache-control'] ?? '', /private, no-store/i);
    assert.ok(!created.headers['set-cookie']);
    const saved = created.json;
    assert.equal(saved.status, 'published');
    assert.equal(saved.rights, 'authorized');
    assert.equal(saved.mimeType, 'image/png');
    assert.equal(saved.width, 64);
    assert.equal(saved.height, 64);
    const repeated = await post(sessions.author);
    assert.equal(repeated.status, 200);
    assert.deepEqual(repeated.json, saved);
    const row = await pool.query(
      `SELECT m.owner_id, m.rights, m._status, b.bytes FROM public.media m
      JOIN ntc_security.media_blobs b ON b.media_id = m.id WHERE m.id = $1`,
      [saved.id],
    );
    assert.equal(row.rowCount, 1);
    assert.equal(row.rows[0].owner_id, sessions.owners.author);
    assert.equal(row.rows[0].rights, 'authorized');
    assert.equal(row.rows[0]._status, 'published');
    assert.equal(createHash('sha256').update(row.rows[0].bytes).digest('hex'), saved.sha256);
    assert.equal((await sharp(row.rows[0].bytes).metadata()).format, 'png');

    stage = 'cota de armazenamento e repetição sem nova alocação';
    // Preparar somente a capacidade da fixture, não gerar eventos de ingestão artificiais.
    for (let n = 1; n < 20; n += 1) {
      const seed = await sharp({
        create: { width: 1, height: 1, channels: 3, background: { r: n, g: 0, b: 0 } },
      })
        .png()
        .toBuffer();
      const item = await pool.query(
        `INSERT INTO public.media
          (owner_id, title, alt, rights, _status, filename, mime_type, filesize, width, height)
        VALUES ($1, 'Cota sintética', 'Alternativa', 'restricted', 'draft',
          $2, 'image/png', $3, 1, 1) RETURNING id`,
        [sessions.owners.author, randomUUID() + '.png', seed.length],
      );
      seeded.push(item.rows[0].id);
      await pool.query(
        `INSERT INTO ntc_security.media_blobs (media_id, owner_id, digest, bytes)
        VALUES ($1, $2, $3, $4)`,
        [item.rows[0].id, sessions.owners.author, createHash('sha256').update(seed).digest(), seed],
      );
    }
    const other = await sharp({
      create: { width: 1, height: 1, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    const quota = await post(sessions.author, other);
    assert.equal(quota.status, 409);
    assert.deepEqual(quota.json, { error: 'media_quota' });
    const retry = await post(sessions.author);
    assert.equal(retry.status, 200);
    assert.deepEqual(retry.json, saved);
    const count = await pool.query('SELECT count(*)::int AS n FROM ntc_security.media_blobs');
    assert.equal(count.rows[0].n, 20);
    console.log('OK: upload binário privado via Next, autorização, repetição e cota por usuário.');
  } catch (error) {
    console.error('Falha na prova de upload privado: ' + stage);
    throw error;
  } finally {
    // O banco é descartável e a prova começa sem outras mídias.
    await pool.query(
      `DELETE FROM public.media WHERE id = ANY($1::integer[])
      OR id IN (SELECT media_id FROM ntc_security.media_blobs)`,
      [seeded],
    );
    const count = await pool.query('SELECT count(*)::int AS n FROM ntc_security.media_blobs');
    assert.equal(count.rows[0].n, 0);
  }
}
