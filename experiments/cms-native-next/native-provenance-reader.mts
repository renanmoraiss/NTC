import { validReferenceId } from './native-draft-structure-contract.mts';
import { parseSqlPositiveSafeInteger } from './native-sql-numeric-contract.mts';

// Minimal read-only SQL capability: row values are untrusted until validated.
// This structural contract does not claim to type the entire PostgreSQL driver.
export type ProvenanceReaderClient = {
  query(sql: string, values?: string[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};
type BlockReason =
  | 'invalid-identity' | 'consistent-read-required' | 'provenance-schema-missing'
  | 'missing-or-ambiguous-evidence' | 'invalid-provenance-row' | 'reverse-provenance-divergence';
type Blocked = { classification: 'blocked'; reason: BlockReason; authorized: false };
type NormalizedRow = Record<string, unknown> & {
  id: number; logicalKey: string; contentCollection: 'entries'; documentId: number;
  operationFingerprint: string; dataFingerprint: string;
};
export type EntryProvenanceRow = NormalizedRow & { physicalKey: string };
export type ProvenanceReadResult = Blocked | {
  classification: 'rows-matched'; logicalRows: [EntryProvenanceRow];
  physicalRows: [EntryProvenanceRow]; authorized: false;
};

const denied = (reason: BlockReason): Blocked => ({ classification: 'blocked', reason, authorized: false });
const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';
const logicalValid = (key: unknown): key is string => typeof key === 'string' && key.startsWith('entries:') &&
  key.length > 'entries:'.length && key.length <= 600 && !/[\u0000-\u001f\u007f]/u.test(key);
const hex = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function normalize(row: unknown): NormalizedRow | null {
  if (!isRow(row)) return null;
  const documentId = parseSqlPositiveSafeInteger(row.documentId);
  if (!validReferenceId(row.id) || !validReferenceId(documentId) || !logicalValid(row.logicalKey) ||
      row.contentCollection !== 'entries' || !hex(row.operationFingerprint) ||
      !hex(row.dataFingerprint)) return null;
  // Preserve the SQL projection, including physicalKey; the reverse lookup
  // validates that key before a successful result is constructed.
  return {
    ...row, id: row.id, logicalKey: row.logicalKey, contentCollection: row.contentCollection,
    documentId, operationFingerprint: row.operationFingerprint, dataFingerprint: row.dataFingerprint,
  };
}

// Internal read-only adapter for historical provenance. Does not authenticate
// the independent review, load the document, or grant adoption. No HTTP path.
export async function readAdoptionProvenanceRows(
  client: ProvenanceReaderClient, logicalKey: unknown, documentId: unknown,
): Promise<ProvenanceReadResult> {
  if (!logicalValid(logicalKey) || !validReferenceId(documentId)) return denied('invalid-identity');
  const settings = await client.query(
    "SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS read_only",
  );
  const setting = settings.rows[0];
  if (settings.rowCount !== 1 || !isRow(setting) ||
      (setting.isolation !== 'repeatable read' && setting.isolation !== 'serializable') ||
      setting.read_only !== 'on') return denied('consistent-read-required');
  const relation = await client.query("SELECT to_regclass('public.import_provenance') IS NOT NULL AS present");
  const table = relation.rows[0];
  if (!isRow(table) || table.present !== true) return denied('provenance-schema-missing');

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
  const l = normalize(logical.rows[0]);
  const p = normalize(physical.rows[0]);
  if (!l || !p) return denied('invalid-provenance-row');
  const physicalKey = 'entries:' + documentId;
  if (l.id !== p.id || l.logicalKey !== logicalKey || p.logicalKey !== logicalKey ||
      l.physicalKey !== physicalKey || p.physicalKey !== l.physicalKey ||
      l.documentId !== documentId || p.documentId !== documentId ||
      l.operationFingerprint !== p.operationFingerprint || l.dataFingerprint !== p.dataFingerprint)
    return denied('reverse-provenance-divergence');
  return {
    classification: 'rows-matched', logicalRows: [{ ...l, physicalKey }],
    physicalRows: [{ ...p, physicalKey }], authorized: false,
  };
}

