import assert from 'node:assert/strict';
import { createContentCollections } from './content-model.mts';
import { fingerprint } from './cms-migration/payload-contract.mjs';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mts';
import { verifyAdoptionImportEvidence } from './cms-migration/adoption-import-evidence.mts';
import { readAdoptionProvenanceRows, inspectImportedDependencies } from './native-adoption-provenance.mts';
import { readImportedEntry, inspectImportedRevisionPair } from './native-import-projection.mts';

// Real SQL, disposable integrated database only. No institutional records.
export async function proveAdoptionProvenance(pool, owner) {
  assert.equal(process.env.NTC_CMS_INTEGRATED_FIXTURE, '1');
  const client = await pool.connect();
  let entryId;
  let provenanceId;
  let revisionId;
  let mediaId;
  const categoryIds = [];
  const dependencyProvenanceIds = [];
  const definitions = createContentCollections();
  const record = {
    id: 'entries:synthetic-adoption-provenance-ci', collection: 'entries',
    lookup: { field: 'slug', value: 'native-import-origin-ci' },
    fields: { slug: 'native-import-origin-ci', title: 'Origem sintética', kind: 'post', sourceDate: '2020-01-01' },
    bindings: [
      { field: 'categories', many: true, targets: ['categories:projection-b', 'categories:projection-a'] },
      { field: 'cover', many: false, targets: ['media:projection-fixture'] },
    ],
    body: [
      { fields: { blockType: 'paragraph', blockName: 'Texto original', runs: [
        { text: 'Texto histórico ', format: 'strong', href: null },
        { text: 'Link', format: 'plain', href: '/quem-somos/' },
      ] }, mediaTarget: null },
      { fields: { blockType: 'heading', text: 'Seção', level: 'h2' }, mediaTarget: null },
      { fields: { blockType: 'list', style: 'ordered', items: [
        { runs: [{ text: 'Primeiro', format: 'plain', href: '' }] },
        { runs: [{ text: 'Segundo', format: 'emphasis', href: null }] },
      ] }, mediaTarget: null },
      { fields: { blockType: 'image', alt: 'Imagem histórica', caption: null }, mediaTarget: 'media:projection-fixture' },
    ], media: null,
    sourceFingerprint: fingerprint('source-ci'), candidateFingerprint: fingerprint('candidate-ci'),
  };
  const denied = (reason) => ({ classification: 'blocked', reason, authorized: false });
  try {
    const guard = await client.query(
      "SELECT current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc' AS allowed",
    );
    assert.equal(guard.rows[0]?.allowed, true);
    await client.query('BEGIN');
    const entry = await client.query(
      `INSERT INTO public.entries (owner_id, slug, title, kind, source_date, _status)
      VALUES ($1, $2, $3, 'post', $4, 'draft') RETURNING id`,
      [owner, record.fields.slug, record.fields.title, record.fields.sourceDate],
    );
    assert.equal(entry.rowCount, 1);
    entryId = entry.rows[0].id;
    for (const suffix of ['a', 'b']) {
      const category = await client.query(
        `INSERT INTO public.categories (owner_id, slug, title, _status)
         VALUES ($1, $2, $3, 'draft') RETURNING id`,
        [owner, 'native-projection-category-' + suffix, 'Categoria ' + suffix],
      );
      categoryIds.push(category.rows[0].id);
    }
    const media = await client.query(
      `INSERT INTO public.media (owner_id, title, alt, rights, _status, filename, mime_type, filesize, width, height)
       VALUES ($1, 'Imagem sintética', 'Imagem sintética', 'unverified', 'draft',
        'native-projection-fixture.png', 'image/png', 128, 8, 8) RETURNING id`, [owner],
    );
    mediaId = media.rows[0].id;
    await client.query(
      "UPDATE public.entries SET cover_id = $2, source_modified = '2020-01-02T01:02:03-03:00' WHERE id = $1",
      [entryId, mediaId],
    );
    record.fields.sourceModified = '2020-01-02T01:02:03-03:00';
    const categories = [...categoryIds].reverse();
    const body = record.body.map(({ fields, mediaTarget }) => ({
      ...structuredClone(fields), ...(mediaTarget ? { media: mediaId } : {}),
    }));
    const expectedDocument = { id: entryId, owner, ...record.fields, _status: 'draft',
      categories, cover: mediaId, body };
    for (const [index, category] of categories.entries())
      await client.query(
        `INSERT INTO public.entries_rels ("order", parent_id, path, categories_id)
         VALUES ($1, $2, 'categories', $3)`, [index + 1, entryId, category],
      );
    const prefix = 'projection-ci-' + entryId;
    const paragraph = prefix + '-p';
    const heading = prefix + '-h';
    const list = prefix + '-l';
    const image = prefix + '-i';
    await client.query(
      `INSERT INTO public.entries_blocks_paragraph (_order, _parent_id, _path, id, block_name)
       VALUES (1, $1, 'body', $2, $3)`, [entryId, paragraph, body[0].blockName],
    );
    for (const [index, run] of body[0].runs.entries())
      await client.query(
        `INSERT INTO public.entries_blocks_paragraph_runs (_order, _parent_id, id, text, format, href)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [index + 1, paragraph, paragraph + '-' + index, run.text, run.format, run.href],
      );
    await client.query(
      `INSERT INTO public.entries_blocks_heading (_order, _parent_id, _path, id, text, level)
       VALUES (2, $1, 'body', $2, $3, $4)`, [entryId, heading, body[1].text, body[1].level],
    );
    await client.query(
      `INSERT INTO public.entries_blocks_list (_order, _parent_id, _path, id, style)
       VALUES (3, $1, 'body', $2, $3)`, [entryId, list, body[2].style],
    );
    for (const [index, item] of body[2].items.entries()) {
      const itemId = list + '-' + index;
      await client.query(
        'INSERT INTO public.entries_blocks_list_items (_order, _parent_id, id) VALUES ($1, $2, $3)',
        [index + 1, list, itemId],
      );
      const run = item.runs[0];
      await client.query(
        `INSERT INTO public.entries_blocks_list_items_runs (_order, _parent_id, id, text, format, href)
         VALUES (1, $1, $2, $3, $4, $5)`, [itemId, itemId + '-run', run.text, run.format, run.href],
      );
    }
    await client.query(
      `INSERT INTO public.entries_blocks_image (_order, _parent_id, _path, id, media_id, alt, caption)
       VALUES (4, $1, 'body', $2, $3, $4, $5)`, [entryId, image, mediaId, body[3].alt, body[3].caption],
    );
    const dataFingerprint = fingerprint(projectPersistedDocument('entries', expectedDocument, definitions).projectedData);
    const operationFingerprint = fingerprint({
      domain: 'ntc-native-migration-v1', record, ownerId: owner,
    });
    const inserted = await client.query(
      `INSERT INTO public.import_provenance
      (logical_key, physical_key, content_collection, document_id, operation_fingerprint, data_fingerprint)
      VALUES ($1, $2, 'entries', $3, $4, $5) RETURNING id`,
      [record.id, 'entries:' + entryId, entryId, operationFingerprint, dataFingerprint],
    );
    assert.equal(inserted.rowCount, 1);
    provenanceId = inserted.rows[0].id;
    await client.query('COMMIT');

    assert.deepEqual(await readAdoptionProvenanceRows(client, record.id, entryId), denied('consistent-read-required'));
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.deepEqual(await readAdoptionProvenanceRows(client, record.id, 0), denied('invalid-identity'));
    const rows = await readAdoptionProvenanceRows(client, record.id, entryId);
    assert.equal(rows.classification, 'rows-matched');
    assert.equal(rows.authorized, false);
    assert.deepEqual(rows.logicalRows, rows.physicalRows);
    assert.equal(rows.logicalRows[0].documentId, entryId);
    const observed = await readImportedEntry(client, entryId);
    assert.equal(observed.length, 1);
    assert.deepEqual(projectPersistedDocument('entries', observed[0], definitions),
      projectPersistedDocument('entries', expectedDocument, definitions));
    assert.equal(observed[0].body[0].runs[0].href, null);
    assert.equal(observed[0].body[2].items[0].runs[0].href, '');
    assert.equal(observed[0].body[0].blockName, 'Texto original');
    assert.equal(observed[0].body[3].caption, null);
    const verify = (documents) => verifyAdoptionImportEvidence({
      reviewedRecord: record, expectedDocument, documents,
      logicalRows: rows.logicalRows, physicalRows: rows.physicalRows, definitions,
    });
    assert.deepEqual(verify(observed),
      { classification: 'import-evidence-matched', reason: null, authorized: false });
    assert.deepEqual(await readAdoptionProvenanceRows(client, 'entries:absent-fixture', entryId),
      denied('missing-or-ambiguous-evidence'));
    assert.deepEqual(await readAdoptionProvenanceRows(client, record.id, entryId + 1),
      denied('missing-or-ambiguous-evidence'));
    assert.equal((await client.query('SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = $1',
      [entryId])).rowCount, 0);
    await client.query('COMMIT');

    // A different literal href or label must change historical evidence,
    // even if the editor would normalize the optional field.
    for (const [sql, params, undo, undoParams] of [
      ["UPDATE public.entries_blocks_paragraph_runs SET href = '' WHERE _parent_id = $1 AND _order = 1",
        [paragraph], "UPDATE public.entries_blocks_paragraph_runs SET href = NULL WHERE _parent_id = $1 AND _order = 1", [paragraph]],
      ["UPDATE public.entries_blocks_paragraph SET block_name = 'Alterado' WHERE id = $1",
        [paragraph], "UPDATE public.entries_blocks_paragraph SET block_name = 'Texto original' WHERE id = $1", [paragraph]],
      ["UPDATE public.entries_blocks_image SET caption = '' WHERE id = $1",
        [image], "UPDATE public.entries_blocks_image SET caption = NULL WHERE id = $1", [image]],
    ]) {
      assert.equal((await client.query(sql, params)).rowCount, 1);
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      assert.deepEqual(verify(await readImportedEntry(client, entryId)), denied('conflict-divergent'));
      await client.query('COMMIT');
      assert.equal((await client.query(undo, undoParams)).rowCount, 1);
    }
    // Duplicate order across block tables must be rejected, never silently sorted.
    assert.equal((await client.query('UPDATE public.entries_blocks_heading SET _order = 1 WHERE id = $1', [heading])).rowCount, 1);
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await assert.rejects(readImportedEntry(client, entryId), /Projeção histórica incompatível/);
    await client.query('COMMIT');
    assert.equal((await client.query('UPDATE public.entries_blocks_heading SET _order = 2 WHERE id = $1', [heading])).rowCount, 1);
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.deepEqual(verify(await readImportedEntry(client, entryId)),
      { classification: 'import-evidence-matched', reason: null, authorized: false });
    await client.query('COMMIT');

    // A missing snapshot is not a match, even when the base has valid import evidence.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.deepEqual(await inspectImportedRevisionPair(client, entryId), denied('snapshot-missing'));
    await client.query('COMMIT');
    await client.query('BEGIN');
    const snapshot = await client.query(
      `INSERT INTO public._entries_v (parent_id, version_owner_id, version_slug, version_title,
        version_kind, version_summary, version_publication_date, version_source_date,
        version_source_modified, version_cover_id, version_created_at, version_updated_at,
        version__status, latest)
       SELECT id, owner_id, slug, title, kind::text::public.enum__entries_v_version_kind,
        summary, publication_date, source_date, source_modified, cover_id, created_at, updated_at,
        'draft', true FROM public.entries WHERE id = $1 RETURNING id`, [entryId],
    );
    assert.equal(snapshot.rowCount, 1);
    revisionId = snapshot.rows[0].id;
    const versionRows = {};
    // Fixed table/field descriptors only. Copy values without normalizing
    // NULL, blank strings or block labels. Physical version IDs differ.
    for (const [type, fields, select] of [
      ['paragraph', ', block_name', ', block_name'],
      ['heading', ', text, level, block_name', ', text, level::text::public.enum__entries_v_blocks_heading_level, block_name'],
      ['list', ', style, block_name', ', style::text::public.enum__entries_v_blocks_list_style, block_name'],
      ['image', ', media_id, alt, caption, block_name', ', media_id, alt, caption, block_name'],
    ]) {
      const copied = await client.query(
        `INSERT INTO public._entries_v_blocks_${type} (_order, _parent_id, _path, _uuid${fields})
         SELECT _order, $2, 'version.body', id${select} FROM public.entries_blocks_${type}
         WHERE _parent_id = $1 RETURNING id`, [entryId, revisionId],
      );
      assert.equal(copied.rowCount, 1);
      versionRows[type] = copied.rows[0].id;
    }
    await client.query(
      `INSERT INTO public._entries_v_blocks_paragraph_runs (_order, _parent_id, _uuid, text, format, href)
       SELECT _order, $2, id, text, format::text::public.enum__entries_v_blocks_paragraph_runs_format, href
       FROM public.entries_blocks_paragraph_runs WHERE _parent_id = $1`, [paragraph, versionRows.paragraph],
    );
    const items = await client.query(
      `INSERT INTO public._entries_v_blocks_list_items (_order, _parent_id, _uuid)
       SELECT _order, $2, id FROM public.entries_blocks_list_items WHERE _parent_id = $1
       RETURNING id, _uuid`, [list, versionRows.list],
    );
    assert.equal(items.rowCount, 2);
    for (const item of items.rows)
      await client.query(
        `INSERT INTO public._entries_v_blocks_list_items_runs (_order, _parent_id, _uuid, text, format, href)
         SELECT _order, $2, id, text, format::text::public.enum__entries_v_blocks_list_items_runs_format, href
         FROM public.entries_blocks_list_items_runs WHERE _parent_id = $1`, [item._uuid, item.id],
      );
    await client.query(
      `INSERT INTO public._entries_v_rels ("order", parent_id, path, categories_id)
       SELECT "order", $2, 'version.categories', categories_id FROM public.entries_rels WHERE parent_id = $1`,
      [entryId, revisionId],
    );
    await client.query('COMMIT');
    const matched = { classification: 'revision-pair-matched', revision: revisionId, authorized: false };
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.deepEqual(await inspectImportedRevisionPair(client, entryId), matched);
    assert.deepEqual(verify(await readImportedEntry(client, entryId)),
      { classification: 'import-evidence-matched', reason: null, authorized: false });
    await client.query('COMMIT');

    // Change only the snapshot. The independently verified base still matches
    // historical provenance, but this cannot authorize adoption of the pair.
    for (const [sql, undo, value, reason] of [
      ["UPDATE public._entries_v SET version_source_date = '2020-01-02' WHERE id = $1",
        "UPDATE public._entries_v SET version_source_date = '2020-01-01' WHERE id = $1", revisionId, 'snapshot-content-divergence'],
      ["UPDATE public._entries_v_blocks_image SET caption = '' WHERE id = $1",
        "UPDATE public._entries_v_blocks_image SET caption = NULL WHERE id = $1", versionRows.image, 'snapshot-content-divergence'],
      ["UPDATE public._entries_v_blocks_heading SET text = 'Outro título' WHERE id = $1",
        "UPDATE public._entries_v_blocks_heading SET text = 'Seção' WHERE id = $1", versionRows.heading, 'snapshot-content-divergence'],
      ["UPDATE public._entries_v SET latest = false WHERE id = $1",
        "UPDATE public._entries_v SET latest = true WHERE id = $1", revisionId, 'snapshot-state'],
    ]) {
      assert.equal((await client.query(sql, [value])).rowCount, 1);
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      assert.deepEqual(await inspectImportedRevisionPair(client, entryId), denied(reason));
      assert.deepEqual(verify(await readImportedEntry(client, entryId)),
        { classification: 'import-evidence-matched', reason: null, authorized: false });
      await client.query('COMMIT');
      assert.equal((await client.query(undo, [value])).rowCount, 1);
    }
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.deepEqual(await inspectImportedRevisionPair(client, entryId), matched);
    assert.equal((await client.query('SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = $1',
      [entryId])).rowCount, 0);
    await client.query('COMMIT');
    console.log('OK: equivalência histórica de base e versão, divergência unilateral recusada, sem marcador.');

    const dependencies = [
      ...categoryIds.map((id, index) => {
        const suffix = ['a', 'b'][index];
        return { collection: 'categories', key: 'categories:projection-' + suffix, id,
          fields: { slug: 'native-projection-category-' + suffix, title: 'Categoria ' + suffix },
          lookup: { field: 'slug', value: 'native-projection-category-' + suffix } };
      }),
      { collection: 'media', key: 'media:projection-fixture', id: mediaId,
        fields: { title: 'Imagem sintética', alt: 'Imagem sintética', rights: 'unverified' },
        lookup: { field: 'filename', value: 'native-projection-fixture.png' } },
    ].map(({ collection, key, id, fields, lookup }) => ({
      reviewedRecord: { id: key, collection, lookup, fields, bindings: [], body: null,
        media: null, sourceFingerprint: fingerprint(key + ':source'), candidateFingerprint: fingerprint(key + ':candidate') },
      expectedDocument: { id, owner, ...fields, _status: 'draft',
        ...(collection === 'media' ? { filename: lookup.value, mimeType: 'image/png', filesize: 128, width: 8, height: 8 } : {}) },
    }));
    await client.query('BEGIN');
    for (const { reviewedRecord: dependency, expectedDocument: doc } of dependencies) {
      const result = await client.query(
        `INSERT INTO public.import_provenance
        (logical_key, physical_key, content_collection, document_id, operation_fingerprint, data_fingerprint)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [dependency.id, dependency.collection + ':' + doc.id, dependency.collection, doc.id,
          fingerprint({ domain: 'ntc-native-migration-v1', record: dependency, ownerId: owner }),
          fingerprint(projectPersistedDocument(dependency.collection, doc, definitions).projectedData)],
      );
      assert.equal(result.rowCount, 1);
      dependencyProvenanceIds.push(result.rows[0].id);
    }
    await client.query('COMMIT');
    const input = { reviewedRecord: record, expectedDocument, dependencies };
    const dependencyMatch = { classification: 'dependency-evidence-matched', revision: revisionId, authorized: false };
    const inspect = async (expected = input) => {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const result = await inspectImportedDependencies(client, expected);
      await client.query('COMMIT');
      return result;
    };
    assert.deepEqual(await inspect(), dependencyMatch);
    assert.deepEqual(await inspect({ ...input, dependencies: dependencies.slice(0, 2) }), denied('invalid-dependency-expectation'));
    const swapped = structuredClone(input);
    swapped.reviewedRecord.bindings[0].targets.reverse();
    assert.deepEqual(await inspect(swapped), denied('resolved-document-divergence'));
    for (const [sql, undo, id, reason] of [
      ["UPDATE public.categories SET title = 'Outra categoria' WHERE id = $1",
        "UPDATE public.categories SET title = 'Categoria a' WHERE id = $1", categoryIds[0], 'dependency-document-divergence'],
      ["UPDATE public.media SET alt = 'Outro alt' WHERE id = $1",
        "UPDATE public.media SET alt = 'Imagem sintética' WHERE id = $1", mediaId, 'dependency-document-divergence'],
      ["UPDATE public.import_provenance SET document_id = 1.5 WHERE id = $1",
        "UPDATE public.import_provenance SET document_id = $2 WHERE id = $1", dependencyProvenanceIds[0], 'dependency-provenance-divergence'],
    ]) {
      assert.equal((await client.query(sql, [id])).rowCount, 1);
      assert.deepEqual(await inspect(), denied(reason));
      assert.equal((await client.query(undo, reason === 'dependency-provenance-divergence' ? [id, categoryIds[0]] : [id])).rowCount, 1);
      assert.deepEqual(await inspect(), dependencyMatch);
    }
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.equal((await client.query('SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = $1',
      [entryId])).rowCount, 0);
    await client.query('COMMIT');
    console.log('OK: dependências históricas resolvidas, proprietário ativo, vínculos reversos e fingerprints conferidos; sem autorização de adoção ou mídia.');

    // Malformed numeric and mismatched identities must never be rounded or accepted.
    for (const [value, reason] of [
      ['1.5', 'invalid-provenance-row'],
      ['2147483648', 'invalid-provenance-row'],
      [String(entryId + 1), 'reverse-provenance-divergence'],
    ]) {
      await client.query('BEGIN');
      assert.equal((await client.query('UPDATE public.import_provenance SET document_id = $2::numeric WHERE id = $1',
        [provenanceId, value])).rowCount, 1);
      await client.query('COMMIT');
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      assert.deepEqual(await readAdoptionProvenanceRows(client, record.id, entryId), denied(reason));
      await client.query('COMMIT');
    }
    console.log('OK: proveniência histórica em SQL real, quatro tipos de bloco, relações ordenadas, nulidade literal, divergências e numeric inválido, sem adoção.');
  } finally {
    try {
      await client.query('ROLLBACK');
      await client.query('BEGIN');
      if (dependencyProvenanceIds.length) await client.query('DELETE FROM public.import_provenance WHERE id = ANY($1::integer[])', [dependencyProvenanceIds]);
      if (provenanceId) await client.query('DELETE FROM public.import_provenance WHERE id = $1 AND logical_key = $2',
        [provenanceId, record.id]);
      if (revisionId) {
        await client.query('DELETE FROM public._entries_v WHERE id = $1 AND parent_id = $2', [revisionId, entryId]);
        assert.equal((await client.query('SELECT id FROM public._entries_v WHERE id = $1', [revisionId])).rowCount, 0);
      }
      if (entryId) await client.query('DELETE FROM public.entries WHERE id = $1 AND slug = $2',
        [entryId, record.fields.slug]);
      if (mediaId) await client.query('DELETE FROM public.media WHERE id = $1', [mediaId]);
      if (categoryIds.length) await client.query('DELETE FROM public.categories WHERE id = ANY($1::integer[])', [categoryIds]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  }
}
