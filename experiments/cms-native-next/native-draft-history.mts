import { permitsNativeAction } from './native-access-policy.mts';
import { validId, text } from './native-draft-command.mts';
import type { DraftStructure } from './native-draft-structure-contract.mts';

export type DraftHistoryClient = {
  query(sql: string, values: number[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
};
type ReviewState = 'editing' | 'submitted' | 'approved' | 'rejected';
type ReviewRow = { review_state?: ReviewState | null; review_round?: number | null };
type DraftRow = ReviewRow & { id: number; slug: string; title: string; kind: 'page' | 'post'; summary: string | null; revision?: number };
type HistoryHead = DraftRow & { owner_id: number; revision: number };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export function reviewInfo(row: ReviewRow, actor?: unknown) {
  return {
    reviewState: row.review_state ?? 'editing',
    reviewRound: row.review_round ?? 0,
    reviewAllowed: row.review_state === 'submitted' && permitsNativeAction(actor, 'review.decide'),
  };
}

export function project(row: DraftRow, structure: DraftStructure, revision = row.revision, actor?: unknown) {
  if (!validId(row.id) || !validId(revision)) throw new Error('Revisão editorial incompatível.');
  return {
    id: row.id,
    revision,
    slug: row.slug,
    title: row.title,
    summary: row.summary ?? '',
    kind: row.kind,
    status: 'draft' as const,
    ...reviewInfo(row, actor),
    ...structure,
  };
}

// Janela de trabalho limitada; evidência de publicação não concorre com a poda.
export async function pruneDraftVersions(client: DraftHistoryClient, id: number): Promise<void> {
  await client.query(
    `DELETE FROM public._entries_v v
    WHERE v.parent_id = $1 AND v.id IN (
      SELECT id FROM public._entries_v WHERE parent_id = $1 ORDER BY id DESC OFFSET 10
    )
    AND NOT EXISTS (
      SELECT 1 FROM ntc_security.draft_heads h WHERE h.entry_id = v.parent_id
      AND v.id IN (h.revision, h.review_revision, h.published_revision)
    )
    AND NOT EXISTS (
      SELECT 1 FROM ntc_security.publication_receipts r WHERE r.entry_id = v.parent_id
      AND v.id IN (r.approved_revision, r.published_revision)
    )
    AND NOT EXISTS (
      SELECT 1 FROM ntc_security.publication_withdrawals w WHERE w.entry_id = v.parent_id
      AND v.id = w.reopened_revision
    )`,
    [id],
  );
}

// Chamado apenas após autorização do rascunho sob lock transacional.
export async function readHistory(client: DraftHistoryClient, row: HistoryHead, actor?: unknown) {
  const result = await client.query(
    `SELECT id, version_title AS title, latest, version_owner_id AS owner_id,
      version_slug AS slug, version_kind AS kind
    FROM public._entries_v WHERE parent_id = $1 ORDER BY id DESC LIMIT 10 FOR SHARE`,
    [row.id],
  );
  const versions = result.rows;
  const incompatible = () => new Error('Histórico editorial incompatível.');
  if (result.rowCount !== versions.length || versions.length === 0 || versions.length > 10) throw incompatible();
  const projected = versions.map((version, index) => {
    if (!record(version) || !validId(version.id) ||
        (index === 0 && version.id !== row.revision) ||
        version.owner_id !== row.owner_id || version.slug !== row.slug || version.kind !== row.kind ||
        !text(version.title, 300, true) || (index === 0 ? version.latest !== true : version.latest === true)) {
      throw incompatible();
    }
    return { revision: version.id, title: version.title };
  });
  return { id: row.id, revision: row.revision, ...reviewInfo(row, actor), versions: projected };
}

export async function snapshot(client: DraftHistoryClient, id: number): Promise<number> {
  const result = await client.query(
    `INSERT INTO public._entries_v (
      parent_id, version_owner_id, version_slug, version_title, version_kind,
      version_summary, version_updated_at, version_created_at, version__status, latest
    ) SELECT id, owner_id, slug, title, kind::text::public.enum__entries_v_version_kind,
      summary, updated_at, created_at, 'draft', true
    FROM public.entries WHERE id = $1 AND _status = 'draft' RETURNING id`,
    [id],
  );
  const row = result.rows[0];
  if (result.rowCount !== 1 || result.rows.length !== 1 || !record(row) || !validId(row.id)) {
    throw new Error('Versão editorial não confirmada.');
  }
  return row.id;
}
