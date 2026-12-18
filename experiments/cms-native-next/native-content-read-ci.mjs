import assert from 'node:assert/strict';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig, getPayload } from 'payload';
import { createAdminContentBoundary } from './admin-content-boundary.mts';
import { createContentCollections } from './content-model.mts';
import { readNativeNextEnvironment } from './native-next-environment.mts';
import { verifyNativeNavigationBrowser } from './cms-native-navigation-browser.mjs';
import { proveNativeDrafts } from './native-drafts-ci.mjs';
import { proveStructuredDrafts } from './native-draft-structure-ci.mjs';
import { proveAdoptionProvenance } from './native-adoption-provenance-ci.mjs';
import { inspectAdoptionCandidate, revalidateAdoptionEvidence } from './native-adoption-preflight.mts';
import { writeDraftStructure } from './native-draft-structure.mts';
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
    // Inspeção de registros nativos sem marcador, antes de qualquer adoção.
    // A transação somente leitura é a prova de que o diagnóstico não escreve.
    const inspection = await payload.db.pool.connect();
    try {
      await inspection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const types = await inspection.query(
        `SELECT table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND (
          (table_name = 'entries' AND column_name IN
            ('source_date', 'source_modified', 'publication_date', 'created_at', 'updated_at'))
          OR (table_name = '_entries_v' AND column_name IN
            ('version_source_date', 'version_source_modified', 'version_publication_date',
             'version_created_at', 'version_updated_at'))
        )`,
      );
      assert.equal(types.rowCount, 10);
      for (const column of types.rows) {
        const source = /source_(date|modified)$/.test(column.column_name);
        assert.equal(column.data_type, source ? 'character varying' : 'timestamp with time zone');
      }
      const published = await inspectAdoptionCandidate(inspection, own.id);
      assert.equal(published.classification, 'blocked');
      assert.ok(published.reasons.includes('not-draft'));
      const candidate = await inspectAdoptionCandidate(inspection, draft.id);
      assert.equal(candidate.authorized, false);
      assert.ok(['blocked', 'structural-candidate'].includes(candidate.classification));
      assert.deepEqual(await inspectAdoptionCandidate(inspection, draft.id), candidate);
      await inspection.query('COMMIT');

      // Divergência e metadados de origem em fixture nativa: nunca converter
      // em candidato estrutural removendo os campos que não sabemos preservar.
      await inspection.query('BEGIN');
      const changed = await inspection.query(
        "UPDATE public.entries SET source_date = '2020-01-01T00:00:00Z' WHERE id = $1",
        [draft.id],
      );
      assert.equal(changed.rowCount, 1);
      const historical = await inspectAdoptionCandidate(inspection, draft.id);
      assert.equal(historical.classification, 'blocked');
      assert.equal(historical.authorized, false);
      assert.ok(historical.reasons.includes('source-metadata-requires-preservation'));
      if (historical.revision !== null)
        assert.ok(historical.reasons.includes('snapshot-scalar-divergence'));
      await inspection.query('ROLLBACK');

      const preserved = await inspection.query(
        'SELECT source_date FROM public.entries WHERE id = $1', [draft.id],
      );
      assert.deepEqual(preserved.rows, [{ source_date: null }]);
      assert.equal((await inspection.query(
        'SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = ANY($1::integer[])',
        [[own.id, draft.id]],
      )).rowCount, 0);
      await inspection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      assert.deepEqual(await inspectAdoptionCandidate(inspection, draft.id), candidate);
      await inspection.query('COMMIT');
      console.log('OK: inspeção de adoção em SQL somente leitura, metadados bloqueados e nenhum marcador criado.');

      // Fixture isolada em rollback: construir um par exato e provar a
      // classificação positiva, os hashes e a sensibilidade aos metadados.
      await inspection.query('BEGIN');
      const seeded = await inspection.query(
        `INSERT INTO public.entries (owner_id, slug, title, kind, summary, _status)
        VALUES ($1, 'native-adoption-digest-ci', 'Origem sintética', 'page', '', 'draft')
        RETURNING id`, [owners.author],
      );
      assert.equal(seeded.rowCount, 1);
      const evidenceId = seeded.rows[0].id;
      const snapshot = await inspection.query(
        `INSERT INTO public._entries_v (
          parent_id, version_owner_id, version_slug, version_title, version_kind,
          version_summary, version_created_at, version_updated_at, version__status, latest
        ) SELECT id, owner_id, slug, title, kind::text::public.enum__entries_v_version_kind,
          summary, created_at, updated_at, 'draft', true FROM public.entries
          WHERE id = $1 RETURNING id`, [evidenceId],
      );
      assert.equal(snapshot.rowCount, 1);
      const revision = snapshot.rows[0].id;
      await writeDraftStructure(inspection, evidenceId, revision, {
        body: [{ blockType: 'heading', text: 'Origem íntegra', level: 'h2' }],
        categories: [],
      });
      const initial = await inspectAdoptionCandidate(inspection, evidenceId);
      assert.equal(initial.classification, 'structural-candidate');
      assert.equal(initial.authorized, false);
      assert.equal(initial.revision, revision);
      assert.equal(initial.evidence.profile, 'ntc-adoption-jsonb-v1');
      assert.match(initial.evidence.baseDigest, /^[a-f0-9]{64}$/);
      assert.equal(initial.evidence.matches, true);
      assert.equal(initial.evidence.baseDigest, initial.evidence.snapshotDigest);

      // Datas históricas são texto: preservar grafia, fuso e precisão originais.
      // Timestamps reais de publicação/criação/alteração usam epoch SQL.
      for (const [baseField, versionField] of [
        ['source_date', 'version_source_date'],
        ['source_modified', 'version_source_modified'],
      ]) {
        await inspection.query('SAVEPOINT adoption_metadata');
        const timestamp = '2020-01-01T12:34:56.123456Z';
        assert.equal((await inspection.query(
          'UPDATE public.entries SET ' + baseField + ' = $2 WHERE id = $1',
          [evidenceId, timestamp],
        )).rowCount, 1);
        const divergent = await inspectAdoptionCandidate(inspection, evidenceId);
        assert.equal(divergent.classification, 'blocked');
        assert.equal(divergent.evidence.matches, false);
        assert.notEqual(divergent.evidence.baseDigest, initial.evidence.baseDigest);
        assert.equal(divergent.evidence.snapshotDigest, initial.evidence.snapshotDigest);
        assert.ok(divergent.reasons.includes('source-metadata-requires-preservation'));
        assert.ok(divergent.reasons.includes('snapshot-scalar-divergence'));
        assert.equal((await inspection.query(
          'UPDATE public._entries_v SET ' + versionField + ' = $2 WHERE id = $1',
          [revision, timestamp],
        )).rowCount, 1);
        const matched = await inspectAdoptionCandidate(inspection, evidenceId);
        assert.equal(matched.evidence.matches, true);
        assert.equal(matched.evidence.baseDigest, divergent.evidence.baseDigest);
        assert.equal(matched.classification, 'blocked');
        assert.equal(matched.authorized, false);
        assert.deepEqual(matched.reasons, ['source-metadata-requires-preservation']);
        // Mesmo instante se interpretado como data, mas grafia histórica distinta.
        // Uma conversão para timestamp perderia a diferença e produziria o mesmo hash.
        const equivalentInstant = '2020-01-01T09:34:56.123456-03:00';
        assert.equal((await inspection.query(
          'UPDATE public._entries_v SET ' + versionField + ' = $2 WHERE id = $1',
          [revision, equivalentInstant],
        )).rowCount, 1);
        const literal = await inspectAdoptionCandidate(inspection, evidenceId);
        assert.equal(literal.classification, 'blocked');
        assert.equal(literal.evidence.matches, false);
        assert.equal(literal.evidence.baseDigest, matched.evidence.baseDigest);
        assert.notEqual(literal.evidence.snapshotDigest, matched.evidence.snapshotDigest);
        assert.ok(literal.reasons.includes('snapshot-scalar-divergence'));
        const stored = await inspection.query(
          'SELECT ' + versionField + ' AS original FROM public._entries_v WHERE id = $1',
          [revision],
        );
        assert.deepEqual(stored.rows, [{ original: equivalentInstant }]);
        await inspection.query('ROLLBACK TO SAVEPOINT adoption_metadata');
        await inspection.query('RELEASE SAVEPOINT adoption_metadata');
        assert.deepEqual(await inspectAdoptionCandidate(inspection, evidenceId), initial);
      }

      // Campo de publicação é timestamp real; preserva precisão do schema e
      // normaliza apenas a representação do mesmo instante, sem mudar o status.
      await inspection.query('SAVEPOINT adoption_publication_date');
      assert.equal((await inspection.query(
        "UPDATE public.entries SET publication_date = '2020-01-01T12:34:56.123Z' WHERE id = $1",
        [evidenceId],
      )).rowCount, 1);
      const publicationDivergence = await inspectAdoptionCandidate(inspection, evidenceId);
      assert.equal(publicationDivergence.evidence.matches, false);
      assert.equal(publicationDivergence.evidence.snapshotDigest, initial.evidence.snapshotDigest);
      assert.equal((await inspection.query(
        "UPDATE public._entries_v SET version_publication_date = '2020-01-01T09:34:56.123-03:00' WHERE id = $1",
        [revision],
      )).rowCount, 1);
      const publicationMatched = await inspectAdoptionCandidate(inspection, evidenceId);
      assert.equal(publicationMatched.evidence.matches, true);
      assert.equal(publicationMatched.classification, 'blocked');
      assert.deepEqual(publicationMatched.reasons, ['source-metadata-requires-preservation']);
      await inspection.query('ROLLBACK TO SAVEPOINT adoption_publication_date');
      await inspection.query('RELEASE SAVEPOINT adoption_publication_date');
      assert.deepEqual(await inspectAdoptionCandidate(inspection, evidenceId), initial);

      await inspection.query(
        'UPDATE public._entries_v_blocks_heading SET text = $2 WHERE _parent_id = $1',
        [revision, 'Origem divergente'],
      );
      const structural = await inspectAdoptionCandidate(inspection, evidenceId);
      assert.equal(structural.classification, 'blocked');
      assert.ok(structural.reasons.includes('snapshot-structure-divergence'));
      assert.equal(structural.evidence.matches, false);
      assert.equal(structural.evidence.baseDigest, initial.evidence.baseDigest);
      assert.notEqual(structural.evidence.snapshotDigest, initial.evidence.snapshotDigest);
      assert.equal((await inspection.query(
        'SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = $1',
        [evidenceId],
      )).rowCount, 0);
      await inspection.query('ROLLBACK');
      assert.equal((await inspectAdoptionCandidate(inspection, evidenceId)).classification, 'not-found');
      console.log('OK: perfil de evidência de adoção, datas de origem, divergência estrutural e rollback sem marcador.');

      // Novo par sintético, temporariamente confirmado para permitir que
      // duas conexões reais observem snapshots distintos. Limpeza por ID exato.
      let pinnedId;
      let pinnedRevision;
      try {
        await inspection.query('BEGIN');
        const inserted = await inspection.query(
          `INSERT INTO public.entries (owner_id, slug, title, kind, summary, _status)
          VALUES ($1, 'native-adoption-pin-ci', 'Revisão inspecionada', 'page', '', 'draft')
          RETURNING id`, [owners.author],
        );
        assert.equal(inserted.rowCount, 1);
        pinnedId = inserted.rows[0].id;
        const pinnedVersion = await inspection.query(
          `INSERT INTO public._entries_v (
            parent_id, version_owner_id, version_slug, version_title, version_kind,
            version_summary, version_created_at, version_updated_at, version__status, latest
          ) SELECT id, owner_id, slug, title, kind::text::public.enum__entries_v_version_kind,
            summary, created_at, updated_at, 'draft', true FROM public.entries
            WHERE id = $1 RETURNING id`, [pinnedId],
        );
        assert.equal(pinnedVersion.rowCount, 1);
        pinnedRevision = pinnedVersion.rows[0].id;
        await writeDraftStructure(inspection, pinnedId, pinnedRevision, {
          body: [{ blockType: 'heading', text: 'Versão analisada', level: 'h2' }],
          categories: [],
        });
        await inspection.query('COMMIT');

        await inspection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const inspected = await inspectAdoptionCandidate(inspection, pinnedId);
        assert.equal(inspected.classification, 'structural-candidate');
        const pin = {
          id: pinnedId, revision: pinnedRevision,
          profile: inspected.evidence.profile, digest: inspected.evidence.baseDigest,
        };
        const matched = { classification: 'matched', reason: null, authorized: false };
        const denied = (reason) => ({ classification: 'blocked', reason, authorized: false });
        assert.deepEqual(await revalidateAdoptionEvidence(inspection, pin), matched);
        for (const invalid of [
          { ...pin, authorized: true },
          { ...pin, revision: 0 },
          { ...pin, digest: 'invalid' },
          { ...pin, profile: 'ntc-publication-jsonb-v1' },
        ]) assert.deepEqual(await revalidateAdoptionEvidence(inspection, invalid), denied('invalid-pin'));
        assert.deepEqual(await revalidateAdoptionEvidence(inspection, { ...pin, revision: pinnedRevision + 1 }), denied('stale-evidence'));
        assert.deepEqual(await revalidateAdoptionEvidence(inspection, { ...pin, digest: '0'.repeat(64) }), denied('stale-evidence'));

        // Alterar ambos os lados mantém a igualdade estrutural, mas invalida
        // a evidência anterior. A conexão de leitura conserva seu snapshot.
        const writer = await payload.db.pool.connect();
        try {
          await writer.query('BEGIN');
          assert.equal((await writer.query(
            "UPDATE public.entries SET title = 'Revisão alterada' WHERE id = $1", [pinnedId],
          )).rowCount, 1);
          assert.equal((await writer.query(
            "UPDATE public._entries_v SET version_title = 'Revisão alterada' WHERE id = $1", [pinnedRevision],
          )).rowCount, 1);
          await writer.query('COMMIT');
        } finally {
          await writer.query('ROLLBACK');
          writer.release();
        }
        assert.deepEqual(await revalidateAdoptionEvidence(inspection, pin), matched);
        await inspection.query('COMMIT');
        assert.deepEqual(await revalidateAdoptionEvidence(inspection, pin), denied('consistent-read-required'));
        await inspection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        assert.deepEqual(await revalidateAdoptionEvidence(inspection, pin), denied('stale-evidence'));
        const current = await inspectAdoptionCandidate(inspection, pinnedId);
        assert.equal(current.classification, 'structural-candidate');
        assert.notEqual(current.evidence.baseDigest, pin.digest);
        assert.deepEqual(await revalidateAdoptionEvidence(inspection, {
          ...pin, digest: current.evidence.baseDigest,
        }), matched);
        assert.equal((await inspection.query(
          'SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = $1', [pinnedId],
        )).rowCount, 0);
        await inspection.query('COMMIT');
        console.log('OK: evidência vinculada à revisão, duas conexões reais, snapshot consistente e recusa de evidência obsoleta.');
      } finally {
        await inspection.query('ROLLBACK');
        if (pinnedId) {
          // FK de versões usa SET NULL, não CASCADE: remover explicitamente
          // a versão da fixture antes da entrada. Nunca varrer versões órfãs.
          await inspection.query('BEGIN');
          if (pinnedRevision) {
            await inspection.query(
              'DELETE FROM public._entries_v WHERE id = $1 AND parent_id = $2',
              [pinnedRevision, pinnedId],
            );
            assert.equal((await inspection.query(
              'SELECT id FROM public._entries_v WHERE id = $1', [pinnedRevision],
            )).rowCount, 0);
          }
          assert.equal((await inspection.query(
            'SELECT id FROM public._entries_v WHERE parent_id = $1', [pinnedId],
          )).rowCount, 0);
          await inspection.query('DELETE FROM public.entries WHERE id = $1 AND slug = $2',
            [pinnedId, 'native-adoption-pin-ci']);
          assert.equal((await inspection.query(
            'SELECT id FROM public.entries WHERE id = $1', [pinnedId],
          )).rowCount, 0);
          await inspection.query('COMMIT');
        }
      }
    } finally {
      await inspection.query('ROLLBACK');
      inspection.release();
    }
    await proveAdoptionProvenance(payload.db.pool, owners.author);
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
      // Somente neste banco descartável: versões sem recibo e uma divergência reversível.
      // O navegador consulta o endpoint real; nenhuma resposta de histórico é simulada.
      withPublicationHistoryFixture: async (id, target, inspect) => {
        const pool = payload.db.pool;
        const source = await pool.query(
          `SELECT v.version_title AS title FROM public._entries_v v
          JOIN public.entries e ON e.id = v.parent_id
          JOIN ntc_security.draft_heads h ON h.entry_id = e.id
          JOIN ntc_security.publication_receipts r ON r.entry_id = e.id AND r.published_revision = v.id
          WHERE e.id = $1 AND v.id = $2 AND e.slug = 'managed-browser-recovery-ci'
            AND e._status = 'draft' AND h.published_revision IS NULL
            AND v.version__status = 'published' AND v.latest IS FALSE
            AND current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc'`,
          [id, target],
        );
        assert.equal(source.rowCount, 1);
        const inserted = await pool.query(
          `INSERT INTO public._entries_v (
            parent_id, version_owner_id, version_slug, version_title, version_kind,
            version_summary, version_created_at, version_updated_at, version_publication_date,
            version__status, latest
          ) SELECT parent_id, version_owner_id, version_slug, version_title, version_kind,
            version_summary, version_created_at, version_updated_at, version_publication_date,
            'published', false FROM public._entries_v CROSS JOIN generate_series(1, 6)
          WHERE parent_id = $1 AND id = $2 RETURNING id`, [id, target],
        );
        const ids = inserted.rows.map((row) => row.id).sort((a, b) => b - a);
        try {
          assert.equal(ids.length, 6);
          await inspect(ids, async () => {
            const changed = await pool.query(
              'UPDATE public._entries_v SET version_title = $3 WHERE parent_id = $1 AND id = $2',
              [id, target, 'Divergência visual sintética'],
            );
            assert.equal(changed.rowCount, 1);
          });
        } finally {
          const restored = await pool.query(
            'UPDATE public._entries_v SET version_title = $3 WHERE parent_id = $1 AND id = $2',
            [id, target, source.rows[0].title],
          );
          const deleted = await pool.query(
            'DELETE FROM public._entries_v WHERE parent_id = $1 AND id = ANY($2::integer[])',
            [id, ids],
          );
          assert.equal(restored.rowCount, 1);
          assert.equal(deleted.rowCount, ids.length);
        }
      },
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
