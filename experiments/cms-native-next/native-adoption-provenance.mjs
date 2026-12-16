import { isDeepStrictEqual } from 'node:util';
import { validReferenceId } from './native-draft-structure-contract.mts';
import { createContentCollections } from './content-model.mjs';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { fingerprint } from './cms-migration/payload-contract.mjs';
import { readImportedEntry, inspectImportedRevisionPair } from './native-import-projection.mjs';
import { verifyAdoptionImportEvidence } from './cms-migration/adoption-import-evidence.mjs';

const denied = (reason) => ({ classification: 'blocked', reason, authorized: false });
const logicalValid = (key) => typeof key === 'string' && key.startsWith('entries:') &&
  key.length > 'entries:'.length && key.length <= 600 && !/[\u0000-\u001f\u007f]/u.test(key);
const hex = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// Internal read-only adapter for historical provenance. Does not authenticate
// the independent review, load the document, or grant adoption. No HTTP path.
export async function readAdoptionProvenanceRows(client, logicalKey, documentId) {
  if (!logicalValid(logicalKey) || !validReferenceId(documentId)) return denied('invalid-identity');
  const settings = await client.query(
    "SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS read_only",
  );
  if (settings.rowCount !== 1 ||
      !['repeatable read', 'serializable'].includes(settings.rows[0].isolation) ||
      settings.rows[0].read_only !== 'on') return denied('consistent-read-required');
  const relation = await client.query("SELECT to_regclass('public.import_provenance') IS NOT NULL AS present");
  if (relation.rows[0]?.present !== true) return denied('provenance-schema-missing');

  // document_id is numeric in the historical migration. Read as text and
  // reject non-integer/out-of-range values before converting to JavaScript.
  const columns = `id, logical_key AS "logicalKey", physical_key AS "physicalKey",
    content_collection::text AS "contentCollection", document_id::text AS "documentId",
    operation_fingerprint AS "operationFingerprint", data_fingerprint AS "dataFingerprint"`;
  const logical = await client.query(
    `SELECT ${columns} FROM public.import_provenance WHERE logical_key = $1 ORDER BY id LIMIT 2`,
    [logicalKey],
  );
  const physical = await client.query(
    `SELECT ${columns} FROM public.import_provenance WHERE physical_key = $1 ORDER BY id LIMIT 2`,
    ['entries:' + documentId],
  );
  if (logical.rows.length !== 1 || physical.rows.length !== 1)
    return denied('missing-or-ambiguous-evidence');
  const normalize = (row) => {
    if (!validReferenceId(row.id) || typeof row.documentId !== 'string' ||
        !/^[1-9][0-9]{0,9}$/.test(row.documentId) ||
        !validReferenceId(Number(row.documentId)) || !logicalValid(row.logicalKey) ||
        row.contentCollection !== 'entries' || !hex(row.operationFingerprint) ||
        !hex(row.dataFingerprint)) return null;
    return { ...row, documentId: Number(row.documentId) };
  };
  const l = normalize(logical.rows[0]);
  const p = normalize(physical.rows[0]);
  if (!l || !p) return denied('invalid-provenance-row');
  if (l.id !== p.id || l.logicalKey !== logicalKey || p.logicalKey !== logicalKey ||
      l.physicalKey !== 'entries:' + documentId || p.physicalKey !== l.physicalKey ||
      l.documentId !== documentId || p.documentId !== documentId ||
      l.operationFingerprint !== p.operationFingerprint || l.dataFingerprint !== p.dataFingerprint)
    return denied('reverse-provenance-divergence');
  return { classification: 'rows-matched', logicalRows: [l], physicalRows: [p], authorized: false };
}

const definitions = createContentCollections();
const plain = (value) => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const targetValid = (key, collection) => typeof key === 'string' && key.startsWith(collection + ':') &&
  key.length > collection.length + 1 && key.length <= 600 && !/[\u0000-\u001f\u007f]/u.test(key);

// Independent expected IDs come from the reviewed migration evidence, not
// from the entry or the provenance rows we are about to verify. This checks
// identity, ownership and semantic evidence for categories/media; it does
// NOT validate media bytes, availability, the review source or authorization.
export async function inspectImportedDependencies(client, {
  reviewedRecord, expectedDocument, dependencies,
} = {}) {
  if (!plain(reviewedRecord) || reviewedRecord.collection !== 'entries' ||
      !plain(expectedDocument) || !validReferenceId(expectedDocument.id) ||
      !validReferenceId(expectedDocument.owner) ||
      !Array.isArray(dependencies) || dependencies.length > 4096 ||
      !Array.isArray(reviewedRecord.bindings) ||
      !(reviewedRecord.body === null || Array.isArray(reviewedRecord.body)))
    return denied('invalid-dependency-expectation');

  // Reconstruct the expected relation values from the trusted mapping,
  // then require complete equality with the independent expected document.
  const map = new Map();
  const physicalKeys = new Set();
  for (const dependency of dependencies) {
    const record = dependency?.reviewedRecord;
    const doc = dependency?.expectedDocument;
    if (!plain(record) || !['categories', 'media'].includes(record.collection) ||
        !targetValid(record.id, record.collection) || map.has(record.id) ||
        !plain(doc) || !validReferenceId(doc.id) || doc.owner !== expectedDocument.owner ||
        doc._status !== 'draft' || !hex(record.sourceFingerprint) ||
        !hex(record.candidateFingerprint) || physicalKeys.has(record.collection + ':' + doc.id))
      return denied('invalid-dependency-expectation');
    map.set(record.id, dependency);
    physicalKeys.add(record.collection + ':' + doc.id);
  }
  const used = new Set();
  function resolve(key, collection) {
    if (!targetValid(key, collection)) throw new Error('Invalid dependency');
    const item = map.get(key);
    if (!item || item.reviewedRecord.collection !== collection) throw new Error('Missing dependency');
    used.add(key);
    return item.expectedDocument.id;
  }
  try {
    const fields = reviewedRecord.fields;
    if (!plain(fields) || ['owner', 'id', '_status', 'body', 'categories', 'cover'].some((key) => Object.hasOwn(fields, key)))
      return denied('invalid-dependency-expectation');
    const intended = { ...fields, id: expectedDocument.id, owner: expectedDocument.owner, _status: 'draft' };
    const seen = new Set();
    for (const binding of reviewedRecord.bindings) {
      if (!plain(binding) || !['categories', 'cover'].includes(binding.field) ||
          seen.has(binding.field) || !Array.isArray(binding.targets) ||
          binding.targets.length === 0 || new Set(binding.targets).size !== binding.targets.length ||
          binding.many !== (binding.field === 'categories') ||
          (!binding.many && binding.targets.length !== 1)) return denied('invalid-dependency-expectation');
      seen.add(binding.field);
      const ids = binding.targets.map((key) => resolve(key, binding.many ? 'categories' : 'media'));
      intended[binding.field] = binding.many ? ids : ids[0];
    }
    if (reviewedRecord.body !== null) {
      intended.body = reviewedRecord.body.map((block) => {
        if (!plain(block?.fields) || Object.hasOwn(block.fields, 'media') || Object.hasOwn(block.fields, 'id'))
          throw new Error('Invalid block');
        if (block.fields.blockType === 'image')
          return { ...block.fields, media: resolve(block.mediaTarget, 'media') };
        if (block.mediaTarget !== null) throw new Error('Invalid block dependency');
        return block.fields;
      });
    }
    if (used.size !== map.size ||
        !isDeepStrictEqual(projectPersistedDocument('entries', intended, definitions),
          projectPersistedDocument('entries', expectedDocument, definitions)))
      return denied('resolved-document-divergence');
  } catch {
    return denied('invalid-dependency-expectation');
  }

  // Reuse the entry provenance guard before reading any dependency rows.
  const rows = await readAdoptionProvenanceRows(client, reviewedRecord.id, expectedDocument.id);
  if (rows.classification !== 'rows-matched') return denied(rows.reason);
  const verified = verifyAdoptionImportEvidence({
    reviewedRecord, expectedDocument, documents: await readImportedEntry(client, expectedDocument.id),
    logicalRows: rows.logicalRows, physicalRows: rows.physicalRows, definitions,
  });
  if (verified.classification !== 'import-evidence-matched') return denied(verified.reason);
  const pair = await inspectImportedRevisionPair(client, expectedDocument.id);
  if (pair.classification !== 'revision-pair-matched') return denied(pair.reason);
  const owner = await client.query(
    "SELECT id FROM public.users WHERE id = $1 AND status = 'active' AND role IN ('administrator', 'editor', 'author')",
    [expectedDocument.owner],
  );
  if (owner.rowCount !== 1) return denied('owner-unavailable');

  // Query both directions together in a bounded batch. A mismatched logical
  // and physical key can never be silently resolved by numeric ID alone.
  const links = await client.query(
    `SELECT id, logical_key, physical_key, content_collection::text AS collection,
      document_id::text AS document_id, operation_fingerprint, data_fingerprint
     FROM public.import_provenance WHERE logical_key = ANY($1::varchar[]) OR physical_key = ANY($2::varchar[])
     ORDER BY id LIMIT $3`,
    [[...map.keys()], [...physicalKeys], dependencies.length + 1],
  );
  if (links.rowCount !== dependencies.length) return denied('dependency-provenance-divergence');
  const byLogical = new Map(links.rows.map((row) => [row.logical_key, row]));
  const byPhysical = new Map(links.rows.map((row) => [row.physical_key, row]));
  if (byLogical.size !== links.rowCount || byPhysical.size !== links.rowCount)
    return denied('dependency-provenance-divergence');

  const categoryIds = dependencies.filter((item) => item.reviewedRecord.collection === 'categories').map((item) => item.expectedDocument.id);
  const mediaIds = dependencies.filter((item) => item.reviewedRecord.collection === 'media').map((item) => item.expectedDocument.id);
  const categories = await client.query(
    'SELECT id, owner_id AS owner, slug, title, _status::text AS "_status" FROM public.categories WHERE id = ANY($1::integer[])',
    [categoryIds],
  );
  const media = await client.query(
    `SELECT id, owner_id AS owner, title, alt, credit, source, source_path AS "sourcePath",
      source_digest AS "sourceDigest", rights::text AS rights, _status::text AS "_status",
      filename, mime_type AS "mimeType", filesize::text, width::text, height::text,
      focal_x::text AS "focalX", focal_y::text AS "focalY", url, thumbnail_u_r_l AS "thumbnailURL"
      FROM public.media WHERE id = ANY($1::integer[])`, [mediaIds],
  );
  if (categories.rowCount !== categoryIds.length || media.rowCount !== mediaIds.length)
    return denied('dependency-document-missing');
  const observed = {
    categories: new Map(categories.rows.map((row) => [row.id, row])),
    media: new Map(media.rows.map((row) => [row.id, row])),
  };
  for (const { reviewedRecord: record, expectedDocument: doc } of dependencies) {
    const physical = record.collection + ':' + doc.id;
    const link = byLogical.get(record.id);
    if (!link || link !== byPhysical.get(physical) || link.collection !== record.collection ||
        link.document_id !== String(doc.id) || !validReferenceId(link.id) ||
        link.operation_fingerprint !== fingerprint({ domain: 'ntc-native-migration-v1', record, ownerId: doc.owner }))
      return denied('dependency-provenance-divergence');
    const actual = { ...observed[record.collection].get(doc.id) };
    if (record.collection === 'media') {
      for (const key of ['filesize', 'width', 'height']) {
        if (typeof actual[key] !== 'string' || !/^[1-9][0-9]*$/.test(actual[key]) ||
            !Number.isSafeInteger(Number(actual[key]))) return denied('dependency-document-divergence');
        actual[key] = Number(actual[key]);
      }
      for (const key of ['focalX', 'focalY']) {
        if (actual[key] !== null) {
          if (typeof actual[key] !== 'string' || !/^[0-9]+(?:\.[0-9]+)?$/.test(actual[key]))
            return denied('dependency-document-divergence');
          actual[key] = Number(actual[key]);
        }
      }
    }
    try {
      const expected = projectPersistedDocument(record.collection, doc, definitions);
      const found = projectPersistedDocument(record.collection, actual, definitions);
      if (!isDeepStrictEqual(expected, found) ||
          link.data_fingerprint !== fingerprint(expected.projectedData))
        return denied('dependency-document-divergence');
    } catch {
      return denied('dependency-document-divergence');
    }
  }
  return { classification: 'dependency-evidence-matched', revision: pair.revision, authorized: false };
}
