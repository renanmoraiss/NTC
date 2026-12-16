import assert from 'node:assert/strict';
import { createContentCollections } from './content-model.mjs';
import { fingerprint } from './cms-migration/payload-contract.mjs';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { verifyAdoptionImportEvidence } from './cms-migration/adoption-import-evidence.mjs';
import { readAdoptionProvenanceRows } from './native-adoption-provenance.mjs';

// Real SQL, disposable integrated database only. No institutional records.
export async function proveAdoptionProvenance(pool, owner) {
  assert.equal(process.env.NTC_CMS_INTEGRATED_FIXTURE, '1');
  const client = await pool.connect();
  let entryId;
  let provenanceId;
  const definitions = createContentCollections();
  const record = {
    id: 'entries:synthetic-adoption-provenance-ci', collection: 'entries',
    lookup: { field: 'slug', value: 'native-import-origin-ci' },
    fields: { slug: 'native-import-origin-ci', title: 'Origem sintética', kind: 'post', sourceDate: '2020-01-01' },
    bindings: [], body: null, media: null,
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
    const expectedDocument = { id: entryId, owner, ...record.fields, _status: 'draft' };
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
    // This fixture is deliberately scalar-only. Observe the actual document
    // in the same snapshot, with no conversion of sourceDate. Full structural
    // import projection is a separate integration requirement.
    const observed = await client.query(
      `SELECT id, owner_id AS owner, slug, title, kind::text AS kind,
       source_date AS "sourceDate", _status::text AS "_status"
       FROM public.entries WHERE id = $1
       AND summary IS NULL AND source_modified IS NULL AND cover_id IS NULL AND publication_date IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.entries_rels WHERE parent_id = $1)
       AND NOT EXISTS (SELECT 1 FROM public.entries_blocks_paragraph WHERE _parent_id = $1)
       AND NOT EXISTS (SELECT 1 FROM public.entries_blocks_heading WHERE _parent_id = $1)
       AND NOT EXISTS (SELECT 1 FROM public.entries_blocks_list WHERE _parent_id = $1)
       AND NOT EXISTS (SELECT 1 FROM public.entries_blocks_image WHERE _parent_id = $1)`,
      [entryId],
    );
    assert.equal(observed.rowCount, 1);
    assert.deepEqual(verifyAdoptionImportEvidence({
      reviewedRecord: record, expectedDocument, documents: observed.rows,
      logicalRows: rows.logicalRows, physicalRows: rows.physicalRows, definitions,
    }), { classification: 'import-evidence-matched', reason: null, authorized: false });
    assert.deepEqual(await readAdoptionProvenanceRows(client, 'entries:absent-fixture', entryId),
      denied('missing-or-ambiguous-evidence'));
    assert.deepEqual(await readAdoptionProvenanceRows(client, record.id, entryId + 1),
      denied('missing-or-ambiguous-evidence'));
    assert.equal((await client.query('SELECT entry_id FROM ntc_security.draft_heads WHERE entry_id = $1',
      [entryId])).rowCount, 0);
    await client.query('COMMIT');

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
    console.log('OK: proveniência histórica em SQL real, dupla identidade, projeção escalar e recusa de numeric inválido, sem adoção.');
  } finally {
    try {
      await client.query('ROLLBACK');
      await client.query('BEGIN');
      if (provenanceId) await client.query('DELETE FROM public.import_provenance WHERE id = $1 AND logical_key = $2',
        [provenanceId, record.id]);
      if (entryId) await client.query('DELETE FROM public.entries WHERE id = $1 AND slug = $2',
        [entryId, record.fields.slug]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  }
}
