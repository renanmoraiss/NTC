import { isDeepStrictEqual } from 'node:util';
import { validEditorialSlug } from './content-model.mjs';
import { validReferenceId } from './native-draft-structure-contract.mts';
import { readDraftStructure } from './native-draft-structure.mjs';

const text = (value, max, required = false) =>
  typeof value === 'string' && value === value.trim() && value.length <= max &&
  (!required || value.length > 0) && !/[\u0000-\u001f\u007f]/u.test(value);

// Separate profile: publication receipts and historical import fingerprints
// retain their original meaning. Source dates are opaque varchar values, not
// timestamps. Preserve them literally; epoch strings apply only to SQL timestamps.
const profile = 'ntc-adoption-jsonb-v1';
async function digest(client, id, revision, scalars, structure) {
  const result = await client.query(
    "SELECT encode(sha256(convert_to(($1::jsonb)::text, 'UTF8')), 'hex') AS digest",
    [JSON.stringify({ profile, id, revision, scalars, structure })],
  );
  const value = result.rows[0]?.digest;
  if (result.rowCount !== 1 || !/^[a-f0-9]{64}$/.test(value ?? ''))
    throw new Error('Impressão digital de adoção indisponível.');
  return value;
}

// Internal diagnostic, not authorization. Caller supplies a consistent database
// snapshot (REPEATABLE READ READ ONLY for inventory). No HTTP entry point,
// no adoption, no repair, no ownership changes, no publishing or SQL writes.
export async function inspectAdoptionCandidate(client, id) {
  if (!validReferenceId(id)) throw new Error('Identificador de inspeção inválido.');
  const entry = await client.query(
    `SELECT e.id, e.owner_id, e.slug, e.title, e.kind, e.summary,
      e._status, e.cover_id, e.source_date, e.source_modified, e.publication_date,
      h.entry_id AS managed,
      jsonb_build_object(
        'owner', e.owner_id, 'slug', e.slug, 'title', e.title, 'kind', e.kind,
        'summary', e.summary, 'status', e._status, 'cover', e.cover_id,
        'sourceDate', e.source_date,
        'sourceModified', e.source_modified,
        'publicationDate', extract(epoch FROM e.publication_date)::text,
        'createdAt', extract(epoch FROM e.created_at)::text,
        'updatedAt', extract(epoch FROM e.updated_at)::text
      ) AS evidence_scalars
      FROM public.entries e LEFT JOIN ntc_security.draft_heads h ON h.entry_id = e.id
      WHERE e.id = $1`, [id],
  );
  const row = entry.rows[0];
  const result = (classification, reasons, revision = null, evidence = null) => ({
    id, revision, classification, reasons, evidence, authorized: false,
  });
  if (!row) return result('not-found', ['entry-missing']);
  if (row.managed !== null) return result('managed', ['existing-editorial-head']);
  const reasons = [];
  if (row._status !== 'draft') reasons.push('not-draft');
  if (!validReferenceId(row.owner_id)) reasons.push('owner-invalid');
  if (!validEditorialSlug(row.slug) || !['page', 'post'].includes(row.kind) ||
      !text(row.title, 300, true) || !text(row.summary ?? '', 600))
    reasons.push('scalar-contract');
  if (row.cover_id !== null || row.source_date !== null || row.source_modified !== null ||
      row.publication_date !== null)
    reasons.push('source-metadata-requires-preservation');
  const versions = await client.query(
    `SELECT v.id, v.latest, v.version__status,
      jsonb_build_object(
        'owner', v.version_owner_id, 'slug', v.version_slug,
        'title', v.version_title, 'kind', v.version_kind,
        'summary', v.version_summary, 'status', v.version__status,
        'cover', v.version_cover_id,
        'sourceDate', v.version_source_date,
        'sourceModified', v.version_source_modified,
        'publicationDate', extract(epoch FROM v.version_publication_date)::text,
        'createdAt', extract(epoch FROM v.version_created_at)::text,
        'updatedAt', extract(epoch FROM v.version_updated_at)::text
      ) AS evidence_scalars,
      (e.owner_id IS NOT DISTINCT FROM v.version_owner_id
       AND e.slug IS NOT DISTINCT FROM v.version_slug
       AND e.title IS NOT DISTINCT FROM v.version_title
       AND e.kind::text IS NOT DISTINCT FROM v.version_kind::text
       AND e.summary IS NOT DISTINCT FROM v.version_summary
       AND e.updated_at IS NOT DISTINCT FROM v.version_updated_at
       AND e.created_at IS NOT DISTINCT FROM v.version_created_at
       AND e.cover_id IS NOT DISTINCT FROM v.version_cover_id
       AND e.source_date IS NOT DISTINCT FROM v.version_source_date
       AND e.source_modified IS NOT DISTINCT FROM v.version_source_modified
       AND e.publication_date IS NOT DISTINCT FROM v.version_publication_date) AS same_scalars
      FROM public._entries_v v JOIN public.entries e ON e.id = v.parent_id
      WHERE v.parent_id = $1 ORDER BY v.id DESC LIMIT 2`, [id],
  );
  // Initial policy for a possible future adoption: one exact native draft
  // snapshot only. Multiple historical versions must never be silently pruned.
  if (versions.rows.length !== 1) {
    reasons.push(versions.rows.length ? 'multiple-versions-require-review' : 'snapshot-missing');
    return result('blocked', reasons);
  }
  const version = versions.rows[0];
  if (version.latest !== true || version.version__status !== 'draft') reasons.push('snapshot-state');
  if (!version.same_scalars) reasons.push('snapshot-scalar-divergence');
  let evidence = null;
  try {
    const base = await readDraftStructure(client, id);
    const snapshot = await readDraftStructure(client, version.id, true);
    if (!isDeepStrictEqual(base, snapshot)) reasons.push('snapshot-structure-divergence');
    const baseDigest = await digest(client, id, version.id, row.evidence_scalars, base);
    const snapshotDigest = await digest(client, id, version.id, version.evidence_scalars, snapshot);
    evidence = { profile, baseDigest, snapshotDigest, matches: baseDigest === snapshotDigest };
    if (!evidence.matches && !reasons.includes('snapshot-scalar-divergence') &&
        !reasons.includes('snapshot-structure-divergence'))
      reasons.push('snapshot-evidence-divergence');
    // Dependencies must be separately reviewed and locked at adoption time.
    if (base.categories.length || base.body.some((block) => block.blockType === 'image'))
      reasons.push('dependencies-require-review');
  } catch (error) {
    if (error?.message !== 'Estrutura editorial incompatível.') throw error;
    reasons.push('structure-contract');
  }
  return result(reasons.length ? 'blocked' : 'structural-candidate', reasons, version.id, evidence);
}

// A review pin is not an authorization token. It is valid only for the exact
// document, revision and digest profile, and cannot grant any mutation.
// This diagnostic uses a consistent read-only transaction; a future writer
// must revalidate under its own locks in the same transaction as adoption.
export async function revalidateAdoptionEvidence(client, pin) {
  const denied = (reason) => ({ classification: 'blocked', reason, authorized: false });
  if (!pin || Object.getPrototypeOf(pin) !== Object.prototype ||
      Reflect.ownKeys(pin).length !== 4 ||
      !['id', 'revision', 'profile', 'digest'].every((key) =>
        Object.hasOwn(Object.getOwnPropertyDescriptor(pin, key) ?? {}, 'value')) ||
      !validReferenceId(pin.id) || !validReferenceId(pin.revision) ||
      pin.profile !== profile || typeof pin.digest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(pin.digest))
    return denied('invalid-pin');
  const expected = { ...pin };
  const transaction = await client.query(
    "SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS read_only",
  );
  if (transaction.rowCount !== 1 ||
      !['repeatable read', 'serializable'].includes(transaction.rows[0].isolation) ||
      transaction.rows[0].read_only !== 'on')
    return denied('consistent-read-required');
  const current = await inspectAdoptionCandidate(client, expected.id);
  if (current.classification !== 'structural-candidate' || current.evidence?.matches !== true)
    return denied('candidate-blocked');
  if (current.revision !== expected.revision || current.evidence.baseDigest !== expected.digest)
    return denied('stale-evidence');
  return { classification: 'matched', reason: null, authorized: false };
}
