import { isDeepStrictEqual } from 'node:util';
import { permitsNativeAction, type NativeAction } from './native-access-policy.mts';
import { auditSecurity } from './native-security-events.mts';
import { validDraftCommand, validId, text, commandStructure, emptyStructure } from './native-draft-command.mts';
export { validDraftCommand } from './native-draft-command.mts';
import { validDraftStructure, type DraftStructure } from './native-draft-structure-contract.mts';
import { project, readHistory, snapshot, pruneDraftVersions } from './native-draft-history.mts';
import { publishDraft, readPublication, withdrawPublication } from './native-publication-workflow.mts';
import { readComparison, readPublicationHistory, readProvenance } from './native-publication-read.mts';
import {
  currentDraftStructure,
  publicationMedia,
  readDraftStructure,
  readEligibleMedia,
  referencesAllowed,
  repairBlockedReferences,
  writeDraftStructure,
} from './native-draft-structure.mts';

export type DraftClient = { query(sql: string, values: (string | number | null | number[])[]): Promise<{ rows: unknown[]; rowCount: number | null }> };
type DraftRow = { id: number; slug: string; title: string; kind: 'page' | 'post'; summary: string | null };
type DraftHead = DraftRow & { owner_id: number; revision: number; review_revision: number | null; review_round: number; review_state: 'editing' | 'submitted' | 'approved' | 'rejected'; approval_media: unknown };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const numericActor = (value: unknown): value is Record<string, unknown> & { id: number } => record(value) && validId(value.id);
const failure = (status: 400 | 404 | 409, error: 'invalid_reference' | 'not_found' | 'conflict') => ({ status, body: { error } });
const incompatible = () => new Error('Rascunho incompatível.');
function draftRow(row: unknown): DraftRow {
  if (!record(row) || !validId(row.id) || typeof row.slug !== 'string' || typeof row.title !== 'string' ||
      (row.kind !== 'page' && row.kind !== 'post') || (row.summary !== null && typeof row.summary !== 'string')) throw incompatible();
  return { id: row.id, slug: row.slug, title: row.title, kind: row.kind, summary: row.summary };
}
function draftHead(row: Record<string, unknown>): DraftHead {
  if (!validId(row.owner_id) || !validId(row.revision) || (row.review_revision !== null && !validId(row.review_revision)) ||
      (row.review_round !== 0 && !validId(row.review_round)) ||
      (row.review_state !== 'editing' && row.review_state !== 'submitted' && row.review_state !== 'approved' && row.review_state !== 'rejected')) throw incompatible();
  return { ...draftRow(row), owner_id: row.owner_id, revision: row.revision, review_revision: row.review_revision, review_round: row.review_round, review_state: row.review_state, approval_media: row.approval_media };
}
function requestedStructure(data: Record<string, unknown>): DraftStructure | null {
  const structure = commandStructure(data);
  if (structure !== null && !validDraftStructure(structure)) throw incompatible();
  return structure;
}

// A API nativa de versões usa as tabelas deste modelo fixado. Somente rascunhos
// gerenciados; o corpo e as relações permitidas são conferidos separadamente.
const load = `SELECT e.id, e.owner_id, e.slug, e.title, e.kind, e.summary,
  h.revision, h.review_revision, h.review_round, h.review_state, h.approval_media
  FROM public.entries e JOIN ntc_security.draft_heads h ON h.entry_id = e.id
  JOIN public._entries_v v ON v.id = h.revision AND v.parent_id = e.id
  WHERE e._status = 'draft' AND v.version__status = 'draft' AND v.latest IS TRUE
    AND h.published_revision IS NULL
    AND e.owner_id = v.version_owner_id AND e.slug = v.version_slug
    AND e.title = v.version_title AND e.kind::text = v.version_kind::text
    AND e.summary IS NOT DISTINCT FROM v.version_summary
    AND e.updated_at = v.version_updated_at AND e.created_at = v.version_created_at
    AND e.cover_id IS NULL AND e.publication_date IS NULL
    AND e.source_date IS NULL AND e.source_modified IS NULL
    AND v.version_cover_id IS NULL AND v.version_publication_date IS NULL
    AND v.version_source_date IS NULL AND v.version_source_modified IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public._entries_v other
      WHERE other.parent_id = e.id AND (
        other.version__status IS NULL
        OR (other.version__status = 'draft' AND other.version_publication_date IS NOT NULL)
        OR (other.version__status = 'published' AND other.version_publication_date IS NULL)
        OR (other.latest IS TRUE AND other.id <> h.revision)
        OR other.id > h.revision
        OR other.version_cover_id IS NOT NULL
        OR other.version_source_date IS NOT NULL
        OR other.version_source_modified IS NOT NULL
      )
    )`;

const publicationDependencies = { currentDraftStructure, readDraftStructure, referencesAllowed, publicationMedia, writeDraftStructure };

// Chamado somente pela autoridade transacional. Não autentica o ator por si só.
export async function runDraftCommand(client: DraftClient, actor: unknown, data: unknown) {
  if (!validDraftCommand(data) || !permitsNativeAction(actor, 'admin.access')) return false;
  if (!numericActor(actor) || data.command === 'session-check') return false;
  if (data.command === 'create') {
    if (!permitsNativeAction(actor, 'draft.create')) return false;
    const structure = requestedStructure(data) ?? emptyStructure();
    if (!(await referencesAllowed(client, actor.id, structure))) return failure(400, 'invalid_reference');
    const result = await client.query(
      `INSERT INTO public.entries (owner_id, slug, title, kind, summary, _status)
      VALUES ($1, $2, $3, $4, $5, 'draft') ON CONFLICT (slug) DO NOTHING
      RETURNING id, slug, title, kind, summary`,
      [actor.id, data.slug, data.title, data.kind, data.summary],
    );
    if (result.rowCount === 0 && result.rows.length === 0) return failure(409, 'conflict');
    if (result.rowCount !== 1 || result.rows.length !== 1) throw incompatible();
    const row = draftRow(result.rows[0]);
    if (row.slug !== data.slug || row.title !== data.title || row.kind !== data.kind || row.summary !== data.summary) throw incompatible();
    const revision = await snapshot(client, row.id);
    await writeDraftStructure(client, row.id, revision, structure);
    const marked = await client.query(
      'INSERT INTO ntc_security.draft_heads (entry_id, revision) VALUES ($1, $2)',
      [row.id, revision],
    );
    if (marked.rowCount !== 1) throw new Error('Rascunho não confirmado.');
    await auditSecurity(client, 'draft.create', 'accepted', actor.id, row.id);
    return { status: 201, body: project(row, structure, revision) };
  }

  if (data.command === 'publication-history') return readPublicationHistory(client, actor, data, readDraftStructure);
  if (data.command === 'publication-provenance') return readProvenance(client, actor, data, readDraftStructure);
  if (data.command === 'publication') return readPublication(client, actor, data.slug, publicationDependencies);
  if (data.command === 'unpublish-check' || data.command === 'unpublish') {
    return withdrawPublication(client, actor, data, publicationDependencies);
  }
  const bySlug = 'slug' in data;
  const repairing = data.command === 'repair';
  const checkingRepair = data.command === 'repair-check';
  const lookup = bySlug ? 'e.slug = $1' : 'e.id = $1';
  const key = bySlug ? data.slug : data.id;
  const result = await client.query(load + ' AND ' + lookup + ' FOR UPDATE OF e, h, v', [key]);
  const raw = result.rows[0];
  const restoring = data.command === 'restore';
  let action: NativeAction = 'draft.read';
  if (['update', 'media', 'repair', 'repair-check'].includes(data.command) || restoring) action = 'draft.update';
  if (data.command === 'submit') action = 'draft.submit';
  if (['decide', 'return-check', 'return'].includes(data.command)) action = 'review.decide';
  if (['publish', 'publish-check'].includes(data.command)) action = 'content.publish';
  if (!record(raw) || !permitsNativeAction(actor, action, { ownerId: raw.owner_id })) return failure(404, 'not_found');
  if (result.rowCount !== 1 || result.rows.length !== 1) throw incompatible();
  const row = draftHead(raw);
  if (bySlug ? row.slug !== key : row.id !== key) throw incompatible();
  if (!bySlug && row.revision !== data.revision) return failure(409, 'conflict');
  if (data.command === 'return-check' || data.command === 'return') {
    if (row.review_state !== 'approved' || row.review_revision !== row.revision) return failure(409, 'conflict');
    await currentDraftStructure(client, row.id, row.revision);
    const plan = { id: row.id, revision: row.revision, round: row.review_round, slug: row.slug };
    if (data.command === 'return-check') return { status: 200, body: plan };
    if (data.round !== row.review_round) return failure(409, 'conflict');
    const returned = await client.query(
      `UPDATE ntc_security.draft_heads SET review_state = 'editing',
        review_revision = NULL, approval_media = NULL
      WHERE entry_id = $1 AND revision = $2 AND review_round = $3
        AND review_state = 'approved' AND review_revision = revision
        AND published_revision IS NULL`,
      [row.id, row.revision, row.review_round],
    );
    if (returned.rowCount !== 1) throw new Error('Devolução editorial não confirmada.');
    await auditSecurity(client, 'review.return', 'accepted', actor.id, row.id);
    return { status: 200, body: { ...plan, reviewState: 'editing' } };
  }
  if (data.command === 'decide') {
    if (row.review_state !== 'submitted' || row.review_round !== data.round) return failure(409, 'conflict');
    const approving = data.decision === 'approve';
    let approvalMedia: Awaited<ReturnType<typeof publicationMedia>> = null;
    if (approving) {
      const current = await currentDraftStructure(client, row.id, row.revision);
      if (!(await referencesAllowed(client, row.owner_id, current))) return failure(404, 'not_found');
      approvalMedia = await publicationMedia(client, row.owner_id, current);
      if (approvalMedia === null) return failure(409, 'conflict');
    }
    const state = approving ? 'approved' : 'rejected';
    const reviewRevision = approving ? row.revision : null;
    const decided = await client.query(
      `UPDATE ntc_security.draft_heads SET review_state = $4::varchar(12),
        review_revision = $5::integer, approval_media = $6::jsonb
      WHERE entry_id = $1 AND revision = $2 AND review_round = $3
        AND review_state = 'submitted' AND review_revision = revision`,
      [row.id, row.revision, row.review_round, state, reviewRevision, approvalMedia === null ? null : JSON.stringify(approvalMedia)],
    );
    if (decided.rowCount !== 1) throw new Error('Decisão editorial não confirmada.');
    const event = approving ? 'review.approve' : 'review.reject';
    await auditSecurity(client, event, 'accepted', actor.id, row.id);
    return { status: 200, body: { id: row.id, revision: row.revision, reviewState: state, reviewRound: row.review_round } };
  }
  const current = await currentDraftStructure(client, row.id, row.revision);
  let repaired: Awaited<ReturnType<typeof repairBlockedReferences>> = null;
  if (repairing || checkingRepair) {
    if (row.review_revision !== null && !permitsNativeAction(actor, 'review.decide')) return failure(404, 'not_found');
    if (repairing && row.review_round !== data.round) return failure(409, 'conflict');
    repaired = await repairBlockedReferences(client, row.owner_id, current);
    if (!repaired) return failure(409, 'conflict');
    const plan = { id: row.id, revision: row.revision, round: row.review_round, positions: repaired.positions, categoryPositions: repaired.categoryPositions };
    if (checkingRepair) return { status: 200, body: plan };
    if (!isDeepStrictEqual(data.positions, plan.positions) || !isDeepStrictEqual(data.categoryPositions, plan.categoryPositions)) return failure(409, 'conflict');
  } else if (!(await referencesAllowed(client, row.owner_id, current))) return failure(404, 'not_found');
  if (data.command === 'publish-check' || data.command === 'publish') {
    return publishDraft(client, actor, row, current, data, publicationDependencies);
  }
  if (data.command === 'get' || data.command === 'preview') {
    if (data.command === 'preview' && data.round !== row.review_round) return failure(409, 'conflict');
    return { status: 200, body: project(row, current, row.revision, actor) };
  }
  if (data.command === 'history') return { status: 200, body: await readHistory(client, row, actor) };
  if (data.command === 'compare') return readComparison(client, row, current, data.target, actor, readDraftStructure, referencesAllowed);
  if (row.review_revision !== null && !repairing) return failure(409, 'conflict');
  if (data.command === 'media') {
    if (row.review_round !== data.round) return failure(409, 'conflict');
    const page = await readEligibleMedia(client, row.owner_id, data.after);
    if (page.docs.some((item) => !validId(item.id) || !text(item.title, 300, true) || !text(item.alt, 500, true))) throw new Error('Catálogo editorial incompatível.');
    return { status: 200, body: { id: row.id, revision: row.revision, round: row.review_round, ...page } };
  }
  if (data.command === 'submit') {
    if (row.review_round !== data.round || !validId(row.review_round + 1)) return failure(409, 'conflict');
    if (!text(row.title, 300, true) || !text(row.summary ?? '', 600)) throw incompatible();
    const submitted = await client.query(
      `UPDATE ntc_security.draft_heads SET review_revision = revision,
        review_state = 'submitted', review_round = review_round + 1
      WHERE entry_id = $1 AND revision = $2 AND review_revision IS NULL AND review_round = $3`,
      [row.id, row.revision, row.review_round],
    );
    if (submitted.rowCount !== 1) throw new Error('Submissão editorial não confirmada.');
    await auditSecurity(client, 'draft.submit', 'accepted', actor.id, row.id);
    const next = { ...row, review_state: 'submitted' as const, review_round: row.review_round + 1 };
    return { status: 200, body: project(next, current, row.revision, actor) };
  }
  let structure = repaired?.structure ?? current;
  let title: string;
  let summary: string;
  if (data.command === 'repair') {
    title = row.title;
    summary = row.summary ?? '';
    if (!text(title, 300, true) || !text(summary, 600)) throw incompatible();
  } else if (data.command === 'restore') {
    const comparison = await readComparison(client, row, current, data.target, undefined, readDraftStructure, referencesAllowed);
    if (comparison.status !== 200) return comparison;
    const previous = comparison.body.previous;
    ({ title, summary } = previous);
    structure = { body: previous.body, categories: previous.categories };
  } else if (data.command === 'update') {
    ({ title, summary } = data);
    structure = requestedStructure(data) ?? current;
  } else {
    return false;
  }
  if (!(await referencesAllowed(client, row.owner_id, structure))) return failure(400, 'invalid_reference');

  const changed = await client.query(
    `UPDATE public.entries SET title = $2, summary = $3, updated_at = clock_timestamp()
    WHERE id = $1 AND _status = 'draft' RETURNING id, slug, title, kind, summary`,
    [row.id, title, summary],
  );
  const retired = await client.query(
    'UPDATE public._entries_v SET latest = false WHERE id = $1 AND latest IS TRUE',
    [row.revision],
  );
  if (changed.rowCount !== 1 || changed.rows.length !== 1 || retired.rowCount !== 1) throw new Error('Alteração editorial não confirmada.');
  const updated = draftRow(changed.rows[0]);
  if (updated.id !== row.id || updated.slug !== row.slug || updated.kind !== row.kind || updated.title !== title || updated.summary !== summary) throw incompatible();
  const revision = await snapshot(client, row.id);
  if (revision <= row.revision) throw new Error('Revisão editorial incompatível.');
  await writeDraftStructure(client, row.id, revision, structure);
  const marked = repairing
    ? await client.query(
        `UPDATE ntc_security.draft_heads SET revision = $2, review_state = 'editing',
          review_revision = NULL, approval_media = NULL
        WHERE entry_id = $1 AND revision = $3 AND review_round = $4`,
        [row.id, revision, row.revision, row.review_round],
      )
    : await client.query(
        `UPDATE ntc_security.draft_heads SET revision = $2, review_state = 'editing'
        WHERE entry_id = $1 AND revision = $3 AND review_revision IS NULL`,
        [row.id, revision, row.revision],
      );
  if (marked.rowCount !== 1) throw new Error('Revisão editorial não confirmada.');
  await pruneDraftVersions(client, row.id);
  if (repairing) {
    await auditSecurity(client, 'draft.repair', 'accepted', actor.id, row.id);
  } else if (restoring) {
    await auditSecurity(client, 'draft.restore', 'accepted', actor.id, row.id);
  } else {
    await auditSecurity(client, 'draft.update', 'accepted', actor.id, row.id);
  }
  const next = { ...updated, review_round: row.review_round };
  return { status: 200, body: project(next, structure, revision) };
}
