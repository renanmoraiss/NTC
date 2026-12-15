import assert from 'node:assert/strict';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig, getPayload } from 'payload';
import { createAdminContentBoundary } from './admin-content-boundary.mjs';
import { createContentCollections } from './content-model.mjs';
import { readNativeNextEnvironment } from './native-next-environment.mjs';
import { verifyNativeNavigationBrowser } from './cms-native-navigation-browser.mjs';
import { proveNativeDrafts } from './native-drafts-ci.mjs';
import { proveStructuredDrafts } from './native-draft-structure-ci.mjs';
import { provePrivateMedia } from './native-private-media-ci.mjs';
import { provePrivateUpload } from './native-media-upload-ci.mjs';
import { proveMediaRights } from './native-media-rights-ci.mjs';

const path = '/api/ntc/admin/content';

export async function proveNativeContent({ request, sessions, authority }) {
  const { connectionString, secret } = readNativeNextEnvironment();
  if (process.env.NTC_CMS_INTEGRATED_FIXTURE !== '1') {
    throw new Error('Conteúdo de prova fora da fixture integrada.');
  }
  const boundary = createAdminContentBoundary();
  const config = await buildConfig({
    ...boundary,
    secret,
    telemetry: false,
    logger: { options: { level: 'silent' } },
    typescript: { autoGenerate: false },
    db: postgresAdapter({
      pool: { connectionString, max: 2, connectionTimeoutMillis: 5000 },
      push: false,
      disableCreateDatabase: true,
    }),
  });
  config.endpoints = [];
  const payload = await getPayload({ config, key: 'integrated-content-ci' });
  const created = [];
  const browserMedia = [];
  async function seed(collection, owner, slug, title, status = 'published') {
    const doc = await payload.create({
      collection,
      data: { owner, slug, title, _status: status },
      overrideAccess: true,
      draft: status === 'draft',
      depth: 0,
    });
    created.push({ collection, id: doc.id });
    return { id: doc.id, title, status };
  }
  const post = (cookie, collection, after = 0) =>
    request(path, {
      headers: cookie ? { Cookie: cookie } : {},
      data: { collection, after },
    });
  async function prepareEditorialBudget() {
    // Somente a fixture integrada; cada grupo mantém o limite real durante sua execução.
    const admission = await authority.db.pool.query(
      `UPDATE ntc_security.admission SET hits = 1,
        window_id = floor(extract(epoch FROM clock_timestamp()) / 300)::bigint
      WHERE scope = 'loopback'
        AND current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc'
      RETURNING hits`,
    );
    assert.equal(admission.rowCount, 1);
    assert.equal(admission.rows[0].hits, 1);
  }
  try {
    await prepareEditorialBudget();
    const { owners } = sessions;
    const own = await seed('entries', owners.author, 'native-own', 'Página do autor');
    const foreign = await seed('entries', owners.editor, 'native-foreign', 'Página de outro autor');
    const draft = await seed(
      'entries',
      owners.author,
      'native-draft',
      'Rascunho do autor',
      'draft',
    );
    const categories = [];
    for (let i = 0; i < 21; i += 1) {
      categories.push(
        await seed('categories', owners.author, 'native-category-' + i, 'Categoria ' + i),
      );
    }
    const foreignCategory = await seed(
      'categories',
      owners.editor,
      'native-other-category',
      'Categoria de outro autor',
    );

    assert.equal((await post(null, 'entries')).status, 401);
    assert.equal((await post(sessions.password, 'entries')).status, 403);
    const author = await post(sessions.author, 'entries');
    assert.equal(author.status, 200);
    assert.match(author.headers['cache-control'] ?? '', /no-store/i);
    assert.ok(!author.headers['set-cookie']);
    assert.deepEqual(author.json, { collection: 'entries', docs: [own, draft], next: null });
    for (const cookie of [sessions.administrator, sessions.editor]) {
      const result = await post(cookie, 'entries');
      assert.equal(result.status, 200);
      assert.deepEqual(result.json, {
        collection: 'entries',
        docs: [own, foreign, draft],
        next: null,
      });
    }
    const concurrent = await Promise.all([
      post(sessions.author, 'entries'),
      post(sessions.editor, 'entries'),
      post(sessions.administrator, 'entries'),
    ]);
    assert.ok(concurrent.every((result) => result.status === 200));
    assert.deepEqual(
      concurrent.map((result) => result.json.docs.length),
      [2, 3, 3],
    );
    for (const options of [
      { method: 'GET', headers: { Cookie: sessions.administrator } },
      { method: 'PATCH', headers: { Cookie: sessions.administrator } },
    ]) {
      assert.equal((await request(path, options)).status, 404);
    }
    const genericWrite = await request('/api/entries', {
      headers: { Cookie: sessions.administrator },
      data: { title: 'Escrita não autorizada' },
    });
    assert.equal(genericWrite.status, 404);

    const first = await post(sessions.author, 'categories');
    assert.equal(first.status, 200);
    assert.deepEqual(first.json.docs, categories.slice(0, 20));
    assert.equal(first.json.next, categories[19].id);
    const last = await post(sessions.author, 'categories', first.json.next);
    assert.equal(last.status, 200);
    assert.deepEqual(last.json.docs, categories.slice(20));
    assert.equal(last.json.next, null);

    for (const collection of [
      'laboratories',
      'equipment',
      'publications',
      'projects',
      'services',
      'people',
      'partners',
      'media',
    ]) {
      const empty = await post(sessions.author, collection);
      assert.equal(empty.status, 200);
      assert.deepEqual(empty.json, { collection, docs: [], next: null });
    }
    for (const data of [
      { collection: 'users', after: 0 },
      { collection: 'entries; DROP TABLE users', after: 0 },
      { collection: 'entries', after: -1 },
      { collection: 'entries', after: '0' },
      { collection: 'entries', after: 0, owner: owners.editor },
      { collection: 'entries', after: 0, role: 'administrator' },
    ]) {
      const rejected = await request(path, {
        headers: { Cookie: sessions.author },
        data,
      });
      assert.equal(rejected.status, 400);
      assert.ok(!Object.hasOwn(rejected.json ?? {}, 'docs'));
    }
    await provePrivateMedia({ payload, authority, sessions });
    await provePrivateUpload({ payload, request, sessions });
    await proveMediaRights({ payload, authority, request, sessions });
    // Provas independentes, cada uma com o limite real de admissão.
    await prepareEditorialBudget();
    await proveNativeDrafts({ payload, authority, request, sessions });
    await prepareEditorialBudget();
    await proveStructuredDrafts({
      payload,
      authority,
      request,
      sessions,
      category: categories[0].id,
      foreignCategory: foreignCategory.id,
    });
    const media = await payload.db.pool.query(
      `INSERT INTO public.media
        (owner_id, title, alt, rights, _status, filename, mime_type, filesize, width, height)
      VALUES ($1, 'Imagem para o navegador', 'Alternativa visual', 'authorized', 'published',
        'browser-media-ci.png', 'image/png', 128, 1, 1)
      RETURNING id, title, alt`,
      [owners.author],
    );
    browserMedia.push(media.rows[0].id);
    // A prova Chromium é independente da prova HTTP; não alterar a política de admissão.
    await prepareEditorialBudget();
    await verifyNativeNavigationBrowser({
      ...sessions,
      content: { own, foreign, draft, media: media.rows[0] },
    });
    console.log('OK: consulta real por propriedade, paginação e projeção mínima das dez coleções.');
  } finally {
    try {
      // Somente registros gerados pelo editor no banco integrado descartável.
      const managed = await payload.db.pool.query('SELECT entry_id FROM ntc_security.draft_heads');
      for (const row of managed.rows) {
        await payload.delete({ collection: 'entries', id: row.entry_id, overrideAccess: true });
      }
      await payload.db.pool.query(
        'DELETE FROM public.media WHERE id IN (SELECT media_id FROM ntc_security.media_blobs)',
      );
      if (browserMedia.length) {
        await payload.db.pool.query('DELETE FROM public.media WHERE id = ANY($1::integer[])', [
          browserMedia,
        ]);
      }
      for (const item of created.reverse()) {
        await payload.delete({ ...item, overrideAccess: true });
      }
      for (const collection of createContentCollections()) {
        const result = await payload.find({
          collection: collection.slug,
          overrideAccess: true,
          limit: 1,
        });
        assert.equal(result.totalDocs, 0);
      }
    } finally {
      await payload.destroy();
    }
  }
}
