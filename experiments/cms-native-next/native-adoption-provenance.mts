import { isDeepStrictEqual } from 'node:util';
import { validReferenceId } from './native-draft-structure-contract.mts';
import {
  indexDependencyLinks,
  indexDependencyDocuments,
  normalizeDependencyMedia,
} from './native-dependency-rows.mts';
import { prepareDependencyExpectation } from './native-dependency-expectation.mts';
import { readAdoptionProvenanceRows } from './native-provenance-reader.mts';
export { readAdoptionProvenanceRows } from './native-provenance-reader.mts';
import { createContentCollections } from './content-model.mts';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';
import { fingerprint } from './cms-migration/payload-contract.mjs';
import { readImportedEntry, inspectImportedRevisionPair } from './native-import-projection.mts';
import { verifyAdoptionImportEvidence } from './cms-migration/adoption-import-evidence.mjs';

type ImportProjectionClient = Parameters<typeof readImportedEntry>[0];
type DependencyClient = ImportProjectionClient & {
  query(
    sql: string,
    values: [logicalKeys: string[], physicalKeys: string[], limit: number],
  ): ReturnType<ImportProjectionClient['query']>;
};
type Blocked = { classification: 'blocked'; reason: string; authorized: false };
type DependencyEvidenceResult =
  Blocked | { classification: 'dependency-evidence-matched'; revision: number; authorized: false };

const denied = (reason: string): Blocked => ({
  classification: 'blocked',
  reason,
  authorized: false,
});
const definitions = createContentCollections();

// Independent expected IDs come from the reviewed migration evidence, not
// from the entry or the provenance rows we are about to verify. This checks
// identity, ownership and semantic evidence for categories/media; it does
// NOT validate media bytes, availability, the review source or authorization.
export async function inspectImportedDependencies(
  client: DependencyClient,
  input: unknown = {},
): Promise<DependencyEvidenceResult> {
  const expectation = prepareDependencyExpectation(input);
  if (expectation.classification === 'blocked') return expectation;
  const { reviewedRecord, expectedDocument, intended, dependencies, logicalKeys, physicalKeys } =
    expectation;

  try {
    if (
      !isDeepStrictEqual(
        projectPersistedDocument('entries', intended, definitions),
        projectPersistedDocument('entries', expectedDocument, definitions),
      )
    )
      return denied('resolved-document-divergence');
  } catch {
    return denied('invalid-dependency-expectation');
  }

  // Reuse the entry provenance guard before reading any dependency rows.
  const rows = await readAdoptionProvenanceRows(client, reviewedRecord.id, expectedDocument.id);
  if (rows.classification !== 'rows-matched') return denied(rows.reason);
  const verified = verifyAdoptionImportEvidence({
    reviewedRecord,
    expectedDocument,
    documents: await readImportedEntry(client, expectedDocument.id),
    logicalRows: rows.logicalRows,
    physicalRows: rows.physicalRows,
    definitions,
  });
  if (verified.classification !== 'import-evidence-matched') {
    const reason: unknown = verified.reason;
    return denied(typeof reason === 'string' ? reason : 'invalid-reviewed-evidence');
  }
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
    [logicalKeys, physicalKeys, dependencies.length + 1],
  );
  const indexedLinks = indexDependencyLinks(links, dependencies.length);
  if (!indexedLinks) return denied('dependency-provenance-divergence');
  const { byLogical, byPhysical } = indexedLinks;

  const categoryIds = dependencies
    .filter((item) => item.reviewedRecord.collection === 'categories')
    .map((item) => item.expectedDocument.id);
  const mediaIds = dependencies
    .filter((item) => item.reviewedRecord.collection === 'media')
    .map((item) => item.expectedDocument.id);
  const categories = await client.query(
    'SELECT id, owner_id AS owner, slug, title, _status::text AS "_status" FROM public.categories WHERE id = ANY($1::integer[])',
    [categoryIds],
  );
  const media = await client.query(
    `SELECT id, owner_id AS owner, title, alt, credit, source, source_path AS "sourcePath",
      source_digest AS "sourceDigest", rights::text AS rights, _status::text AS "_status",
      filename, mime_type AS "mimeType", filesize::text, width::text, height::text,
      focal_x::text AS "focalX", focal_y::text AS "focalY", url, thumbnail_u_r_l AS "thumbnailURL"
      FROM public.media WHERE id = ANY($1::integer[])`,
    [mediaIds],
  );
  const categoryRows = indexDependencyDocuments(categories, categoryIds);
  const mediaRows = indexDependencyDocuments(media, mediaIds);
  if (!categoryRows || !mediaRows) return denied('dependency-document-missing');
  const observed = { categories: categoryRows, media: mediaRows };
  for (const { reviewedRecord: record, expectedDocument: doc } of dependencies) {
    const physical = record.collection + ':' + doc.id;
    const link = byLogical.get(record.id);
    if (
      !link ||
      link !== byPhysical.get(physical) ||
      link.collection !== record.collection ||
      link.document_id !== String(doc.id) ||
      !validReferenceId(link.id) ||
      link.operation_fingerprint !==
        fingerprint({ domain: 'ntc-native-migration-v1', record, ownerId: doc.owner })
    )
      return denied('dependency-provenance-divergence');
    const row = observed[record.collection].get(doc.id);
    const actual = record.collection === 'media' ? normalizeDependencyMedia(row) : row;
    if (!actual) return denied('dependency-document-divergence');
    try {
      const expected = projectPersistedDocument(record.collection, doc, definitions);
      const found = projectPersistedDocument(record.collection, actual, definitions);
      if (
        !isDeepStrictEqual(expected, found) ||
        link.data_fingerprint !== fingerprint(expected.projectedData)
      )
        return denied('dependency-document-divergence');
    } catch {
      return denied('dependency-document-divergence');
    }
  }
  return {
    classification: 'dependency-evidence-matched',
    revision: pair.revision,
    authorized: false,
  };
}
