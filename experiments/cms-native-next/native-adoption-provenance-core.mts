import { isDeepStrictEqual } from 'node:util';
import { validReferenceId } from './native-draft-structure-contract.mts';
import { prepareDependencyExpectation } from './native-dependency-expectation.mts';
import { indexDependencyLinks, indexDependencyDocuments, normalizeDependencyMedia } from './native-dependency-rows.mts';
import { readAdoptionProvenanceRows, type EntryProvenanceRow } from './native-provenance-reader.mts';
import type { HistoricalProjectionClient, ImportedRevisionPair } from './native-import-projection-core.mts';
import type { HistoricalDocument } from './native-import-sql-reader.mts';

type Row = Record<string, unknown>;
type Collection = 'entries' | 'categories' | 'media';
type EntryEvidence = {
  reviewedRecord: Row; expectedDocument: Row; documents: HistoricalDocument[];
  logicalRows: [EntryProvenanceRow]; physicalRows: [EntryProvenanceRow];
};
export type HistoricalEvidenceServices = {
  project(collection: Collection, doc: Row): { projectedData: unknown };
  fingerprint(value: unknown): string;
  readImportedEntry(client: HistoricalProjectionClient, id: number): Promise<HistoricalDocument[]>;
  inspectImportedRevisionPair(client: HistoricalProjectionClient, id: number): Promise<ImportedRevisionPair>;
  verifyAdoptionImportEvidence(input: EntryEvidence): { classification: string; reason: string | null; authorized: false };
};
export type DependencyInspection =
  | { classification: 'blocked'; reason: string; authorized: false }
  | { classification: 'dependency-evidence-matched'; revision: number; authorized: false };
const denied = (reason: string): DependencyInspection => ({ classification: 'blocked', reason, authorized: false });

// Read-only diagnostic. Trusted services preserve the historical semantic profile.
// A match never authorizes adoption, publishing, or media access.
export async function inspectHistoricalDependencies(client: HistoricalProjectionClient, input: unknown, services: HistoricalEvidenceServices): Promise<DependencyInspection> {
  const { project, fingerprint, readImportedEntry, inspectImportedRevisionPair, verifyAdoptionImportEvidence } = services;
  const expectation = prepareDependencyExpectation(input, (doc) => project('entries', doc));
  if (expectation.classification === 'blocked') return denied(expectation.reason);
  const { reviewedRecord, expectedDocument, dependencies, logicalKeys, physicalKeys } = expectation;

  // Reuse the entry provenance guard before reading any dependency rows.
  const rows = await readAdoptionProvenanceRows(client, reviewedRecord.id, expectedDocument.id);
  if (rows.classification !== 'rows-matched') return denied(rows.reason);
  const verified = verifyAdoptionImportEvidence({
    reviewedRecord, expectedDocument, documents: await readImportedEntry(client, expectedDocument.id),
    logicalRows: rows.logicalRows, physicalRows: rows.physicalRows,
  });
  if (verified.classification !== 'import-evidence-matched') return denied(verified.reason ?? 'invalid-reviewed-evidence');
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
  const categoryRows = indexDependencyDocuments(categories, categoryIds);
  const mediaRows = indexDependencyDocuments(media, mediaIds);
  if (!categoryRows || !mediaRows) return denied('dependency-document-missing');
  const observed = { categories: categoryRows, media: mediaRows };
  for (const { reviewedRecord: record, expectedDocument: doc } of dependencies) {
    const physical = record.collection + ':' + doc.id;
    const link = byLogical.get(record.id);
    if (!link || link !== byPhysical.get(physical) || link.collection !== record.collection ||
        link.document_id !== String(doc.id) || !validReferenceId(link.id) ||
        link.operation_fingerprint !== fingerprint({ domain: 'ntc-native-migration-v1', record, ownerId: doc.owner }))
      return denied('dependency-provenance-divergence');
    const row = observed[record.collection].get(doc.id);
    const actual = record.collection === 'media' ? normalizeDependencyMedia(row) : row;
    if (!actual) return denied('dependency-document-divergence');
    try {
      const expected = project(record.collection, doc);
      const found = project(record.collection, actual);
      if (!isDeepStrictEqual(expected, found) ||
          link.data_fingerprint !== fingerprint(expected.projectedData))
        return denied('dependency-document-divergence');
    } catch {
      return denied('dependency-document-divergence');
    }
  }
  return { classification: 'dependency-evidence-matched', revision: pair.revision, authorized: false };
}
