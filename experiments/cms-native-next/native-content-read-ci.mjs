import assert from 'node:assert/strict';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig, getPayload } from 'payload';
import { createAdminContentBoundary } from './admin-content-boundary.mjs';
import { createContentCollections } from './content-model.mjs';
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
import { proveContentReadHttp } from './native-content-read-http-ci.mts';
import { createPublicationHistoryFixture } from './native-publication-history-fixture-ci.mts';
import { proveAdoptionInspection } from './native-adoption-inspection-ci.mts';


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
      await proveAdoptionInspection(
        inspection,
        { ownId: own.id, draftId: draft.id, owner: owners.author },
        { inspect: inspectAdoptionCandidate, writeStructure: writeDraftStructure },
      );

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

    await proveContentReadHttp(request, sessions, { own, foreign, draft, categories });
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
      withPublicationHistoryFixture: createPublicationHistoryFixture(payload.db.pool),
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
