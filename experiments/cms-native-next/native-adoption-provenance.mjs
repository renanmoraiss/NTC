import { validReferenceId } from './native-draft-structure-contract.mjs';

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
