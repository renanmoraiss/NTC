import { isDeepStrictEqual } from 'node:util';
import { validReferenceId } from './native-draft-structure-contract.mts';
import { hasConsistentReadSnapshot } from './native-consistent-read.mts';
import { readHistoricalDocument, type HistoricalDocument, type HistoricalReadLimits } from './native-import-sql-reader.mts';

type SqlId = string | number;
export type HistoricalProjectionClient = {
  query(sql: string, values?: (SqlId | SqlId[])[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};
type BlockReason = 'entry-missing' | 'not-draft' | 'multiple-versions-require-review' | 'snapshot-missing' |
  'snapshot-state' | 'snapshot-timestamp-divergence' | 'snapshot-content-divergence';
export type ImportedRevisionPair =
  | { classification: 'blocked'; reason: BlockReason; authorized: false }
  | { classification: 'revision-pair-matched'; revision: number; authorized: false };
const incompatible = () => new Error('Projeção histórica incompatível.');
const blocked = (reason: BlockReason): ImportedRevisionPair => ({ classification: 'blocked', reason, authorized: false });
const isRow = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

// Internal diagnostic: the caller supplies the existing historical semantic normalizer.
// Matching evidence never authorizes adoption, publication, or a write.
export function createHistoricalProjectionReader(limits: HistoricalReadLimits, project: (doc: HistoricalDocument) => unknown) {
  const { blockLimit, runLimit, itemLimit } = limits;
  async function requireConsistentRead(client: HistoricalProjectionClient): Promise<void> {
    if (!(await hasConsistentReadSnapshot(client))) throw incompatible();
  }
  async function readDocument(client: HistoricalProjectionClient, id: number, revision: number | null): Promise<HistoricalDocument[]> {
    const docs = await readHistoricalDocument(client, id, revision, { blockLimit, runLimit, itemLimit });
    for (const doc of docs) project(doc);
    return docs;
  }
  async function readImportedEntry(client: HistoricalProjectionClient, id: unknown): Promise<HistoricalDocument[]> {
    if (!validReferenceId(id)) throw incompatible();
    await requireConsistentRead(client);
    return readDocument(client, id, null);
  }
  async function inspectImportedRevisionPair(client: HistoricalProjectionClient, id: unknown): Promise<ImportedRevisionPair> {
    if (!validReferenceId(id)) throw incompatible();
    await requireConsistentRead(client);
    const base = await readDocument(client, id, null);
    const document = base[0];
    if (base.length !== 1 || !document) return blocked('entry-missing');
    if (document._status !== 'draft') return blocked('not-draft');
    const versions = await client.query(
      `SELECT v.id, v.latest, v.version__status::text AS status,
      (e.created_at IS NOT DISTINCT FROM v.version_created_at
       AND e.updated_at IS NOT DISTINCT FROM v.version_updated_at) AS same_timestamps
     FROM public._entries_v v JOIN public.entries e ON e.id = v.parent_id
     WHERE v.parent_id = $1 ORDER BY v.id DESC LIMIT 2`, [id],
    );
    if (versions.rows.length !== 1)
      return blocked(versions.rows.length ? 'multiple-versions-require-review' : 'snapshot-missing');
    const row = versions.rows[0];
    if (versions.rowCount !== 1 || !isRow(row) || row.latest !== true || row.status !== 'draft' || !validReferenceId(row.id))
      return blocked('snapshot-state');
    if (row.same_timestamps !== true) return blocked('snapshot-timestamp-divergence');
    const snapshot = await readDocument(client, id, row.id);
    const version = snapshot[0];
    if (snapshot.length !== 1 || !version || !isDeepStrictEqual(project(document), project(version)))
      return blocked('snapshot-content-divergence');
    return { classification: 'revision-pair-matched', revision: row.id, authorized: false };
  }
  return { readImportedEntry, inspectImportedRevisionPair };
}
