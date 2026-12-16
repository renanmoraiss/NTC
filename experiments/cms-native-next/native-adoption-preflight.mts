import { isDeepStrictEqual } from 'node:util';
import { validEditorialSlug } from '../cms-content/editorial-routes.mts';
import { validReferenceId } from './native-draft-structure-contract.mts';
import { parseAdoptionEvidencePin } from './native-adoption-pin.mts';
import { compareAdoptionDigests } from './native-adoption-digest.mts';
import { readDraftStructure } from './native-draft-structure-reader.mts';
import type { AdoptionDigestEvidence } from './native-adoption-digest.mts';
import { hasConsistentReadSnapshot } from './native-consistent-read.mts';

export type AdoptionPreflightClient = {
  query(sql: string, values?: (string | number)[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};
type InspectionReason = 'entry-missing' | 'existing-editorial-head' | 'not-draft' | 'owner-invalid' |
  'scalar-contract' | 'source-metadata-requires-preservation' | 'multiple-versions-require-review' |
  'snapshot-missing' | 'snapshot-state' | 'snapshot-scalar-divergence' | 'snapshot-structure-divergence' |
  'snapshot-evidence-divergence' | 'dependencies-require-review' | 'structure-contract';
export type AdoptionInspection = {
  id: number; revision: number | null;
  classification: 'not-found' | 'managed' | 'blocked' | 'structural-candidate';
  reasons: InspectionReason[]; evidence: AdoptionDigestEvidence | null; authorized: false;
};
type RevalidationReason = 'invalid-pin' | 'consistent-read-required' | 'candidate-blocked' | 'stale-evidence';
export type AdoptionRevalidation =
  | { classification: 'blocked'; reason: RevalidationReason; authorized: false }
  | { classification: 'matched'; reason: null; authorized: false };
const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown, max: number, required = false) =>
  typeof value === 'string' && value === value.trim() && value.length <= max &&
  (!required || value.length > 0) && !/[\u0000-\u001f\u007f]/u.test(value);

// Internal diagnostic, not authorization. Caller supplies a consistent database
// snapshot (REPEATABLE READ READ ONLY for inventory). No HTTP entry point,
// no adoption, no repair, no ownership changes, no publishing or SQL writes.
export async function inspectAdoptionCandidate(client: AdoptionPreflightClient, id: unknown): Promise<AdoptionInspection> {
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
  const result = (classification: AdoptionInspection['classification'], reasons: InspectionReason[],
    revision: number | null = null, evidence: AdoptionDigestEvidence | null = null): AdoptionInspection => ({
    id, revision, classification, reasons, evidence, authorized: false,
  });
  if (entry.rows.length === 0) return result('not-found', ['entry-missing']);
  if (entry.rows.length !== 1 || !isRow(row)) return result('blocked', ['scalar-contract']);
  if (row.managed !== null) return result('managed', ['existing-editorial-head']);
  const reasons: InspectionReason[] = [];
  if (row._status !== 'draft') reasons.push('not-draft');
  if (!validReferenceId(row.owner_id)) reasons.push('owner-invalid');
  if (!validEditorialSlug(row.slug) || (row.kind !== 'page' && row.kind !== 'post') ||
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
  if (!isRow(version) || !validReferenceId(version.id)) {
    reasons.push('snapshot-state');
    return result('blocked', reasons);
  }
  if (version.latest !== true || version.version__status !== 'draft') reasons.push('snapshot-state');
  if (version.same_scalars !== true) reasons.push('snapshot-scalar-divergence');
  let evidence: AdoptionDigestEvidence | null = null;
  try {
    const base = await readDraftStructure(client, id);
    const snapshot = await readDraftStructure(client, version.id, true);
    if (!isDeepStrictEqual(base, snapshot)) reasons.push('snapshot-structure-divergence');
    evidence = await compareAdoptionDigests(client, id, version.id,
      row.evidence_scalars, base, version.evidence_scalars, snapshot);
    if (!evidence.matches && !reasons.includes('snapshot-scalar-divergence') &&
        !reasons.includes('snapshot-structure-divergence'))
      reasons.push('snapshot-evidence-divergence');
    // Dependencies must be separately reviewed and locked at adoption time.
    if (base.categories.length || base.body.some((block) => block.blockType === 'image'))
      reasons.push('dependencies-require-review');
  } catch (error) {
    if (!isRow(error) || error.message !== 'Estrutura editorial incompatível.') throw error;
    reasons.push('structure-contract');
  }
  return result(reasons.length ? 'blocked' : 'structural-candidate', reasons, version.id, evidence);
}

// A review pin is not an authorization token. It is valid only for the exact
// document, revision and digest profile, and cannot grant any mutation.
// This diagnostic uses a consistent read-only transaction; a future writer
// must revalidate under its own locks in the same transaction as adoption.
export async function revalidateAdoptionEvidence(client: AdoptionPreflightClient, pin: unknown): Promise<AdoptionRevalidation> {
  const denied = (reason: RevalidationReason): AdoptionRevalidation => ({ classification: 'blocked', reason, authorized: false });
  const expected = parseAdoptionEvidencePin(pin);
  if (!expected) return denied('invalid-pin');
  if (!(await hasConsistentReadSnapshot(client))) return denied('consistent-read-required');
  const current = await inspectAdoptionCandidate(client, expected.id);
  if (current.classification !== 'structural-candidate' || current.evidence?.matches !== true)
    return denied('candidate-blocked');
  if (current.revision !== expected.revision || current.evidence.baseDigest !== expected.digest)
    return denied('stale-evidence');
  return { classification: 'matched', reason: null, authorized: false };
}
