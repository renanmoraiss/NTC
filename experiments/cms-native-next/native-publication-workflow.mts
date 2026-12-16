import { isDeepStrictEqual } from 'node:util';
import { permitsNativeAction } from './native-access-policy.mts';
import { auditSecurity } from './native-security-events.mts';
import { validId, validSlug, text } from './native-draft-command.mts';
import { snapshot, pruneDraftVersions } from './native-draft-history.mts';
import { classifyPublication, recordPublication, recordWithdrawal } from './native-publication-evidence.mts';
import type { DraftStructure } from './native-draft-structure-contract.mts';

type Client = { query(sql: string, values: (string | number | null | number[])[]): Promise<{ rows: unknown[]; rowCount: number | null }> };
type Actor = { id: number };
type Media = { id: number; sha256: string };
type Head = { id: number; owner_id: number; slug: string; title: string; summary: string | null; kind: 'page' | 'post'; revision: number; review_round: number; approval_media: unknown };
type ApprovedHead = Head & { review_state: unknown; review_revision: unknown };
type PublishedHead = Head & { published_revision: number };
type PublishCommand = { command: 'publish-check'; slug: string } | { command: 'publish'; id: number; revision: number; round: number; confirmed: true };
type WithdrawCommand = { command: 'unpublish-check'; slug: string } | { command: 'unpublish'; id: number; revision: number; publishedRevision: number; round: number; confirmed: true };
export type PublicationDependencies = {
  currentDraftStructure(client: Client, id: number, revision: number): Promise<DraftStructure>;
  readDraftStructure(client: Client, id: number, version: boolean): Promise<DraftStructure>;
  referencesAllowed(client: Client, owner: number, structure: DraftStructure): Promise<boolean>;
  publicationMedia(client: Client, owner: number, structure: DraftStructure): Promise<Media[] | null>;
  writeDraftStructure(client: Client, id: number, revision: number, structure: DraftStructure): Promise<void>;
};
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const failure = (status: 404 | 409, error: 'not_found' | 'conflict') => ({ status, body: { error } });

// Somente no callback autorizado e com lock do rascunho. Nenhuma transação nova.
export async function publishDraft(client: Client, actor: Actor, row: ApprovedHead, current: DraftStructure, data: PublishCommand, deps: PublicationDependencies) {
  if (
    !validSlug(row.slug) ||
    row.review_state !== 'approved' ||
    row.review_revision !== row.revision ||
    !validId(row.review_round) ||
    row.approval_media === null ||
    !text(row.title, 300, true) ||
    !text(row.summary ?? '', 600)
  ) return failure(409, 'conflict');
  const media = await deps.publicationMedia(client, row.owner_id, current);
  if (media === null || !isDeepStrictEqual(media, row.approval_media)) return failure(409, 'conflict');
  const plan = { id: row.id, revision: row.revision, round: row.review_round, slug: row.slug };
  if (data.command === 'publish-check') return { status: 200, body: plan };
  if (data.round !== row.review_round) return failure(409, 'conflict');
  const changed = await client.query(
    `UPDATE public.entries SET _status = 'published', publication_date = statement_timestamp(),
      updated_at = statement_timestamp() WHERE id = $1 AND _status = 'draft'`,
    [row.id],
  );
  const retired = await client.query(
    'UPDATE public._entries_v SET latest = false WHERE id = $1 AND latest IS TRUE',
    [row.revision],
  );
  if (changed.rowCount !== 1 || retired.rowCount !== 1) throw new Error('Publicação não confirmada.');
  const version = await client.query(
    `INSERT INTO public._entries_v (
      parent_id, version_owner_id, version_slug, version_title, version_kind,
      version_summary, version_updated_at, version_created_at, version_publication_date,
      version__status, latest
    ) SELECT id, owner_id, slug, title, kind::text::public.enum__entries_v_version_kind,
      summary, updated_at, created_at, publication_date, 'published', true
    FROM public.entries WHERE id = $1 AND _status = 'published' RETURNING id`,
    [row.id],
  );
  const inserted = version.rows[0];
  if (version.rowCount !== 1 || version.rows.length !== 1 || !record(inserted) || !validId(inserted.id) || inserted.id <= row.revision) {
    throw new Error('Versão publicada não confirmada.');
  }
  const revision = inserted.id;
  await deps.writeDraftStructure(client, row.id, revision, current);
  const marked = await client.query(
    `UPDATE ntc_security.draft_heads SET published_revision = $2
    WHERE entry_id = $1 AND revision = $3 AND review_round = $4 AND published_revision IS NULL`,
    [row.id, revision, row.revision, row.review_round],
  );
  if (marked.rowCount !== 1) throw new Error('Marcador de publicação não confirmado.');
  await recordPublication(client, actor, row, revision, current, media);
  await pruneDraftVersions(client, row.id);
  await auditSecurity(client, 'content.publish', 'accepted', actor.id, row.id);
  return { status: 200, body: { ...plan, publishedRevision: revision, status: 'published' } };
}

// Carregar a publicação mesmo se uma referência estiver indisponível, para permitir retirada.
async function loadPublication(client: Client, key: string | number, bySlug: boolean): Promise<PublishedHead | null> {
  const result = await client.query(
    `SELECT e.id, e.owner_id, e.slug, e.title, e.summary, e.kind,
      h.revision, h.review_round, h.published_revision,
      h.approval_media
    FROM public.entries e JOIN ntc_security.draft_heads h ON h.entry_id = e.id
    JOIN public._entries_v v ON v.parent_id = e.id AND v.id = h.published_revision
    JOIN public._entries_v a ON a.parent_id = e.id AND a.id = h.revision
    WHERE ${bySlug ? 'e.slug' : 'e.id'} = $1 AND e._status = 'published'
      AND h.review_state = 'approved' AND h.review_revision = h.revision
      AND v.version__status = 'published' AND v.latest IS TRUE
      AND a.version__status = 'draft' AND a.latest IS FALSE
      AND e.owner_id = v.version_owner_id AND e.owner_id = a.version_owner_id
      AND e.slug = v.version_slug AND e.slug = a.version_slug
      AND e.title = v.version_title AND e.title = a.version_title
      AND e.kind::text = v.version_kind::text AND e.kind::text = a.version_kind::text
      AND e.summary IS NOT DISTINCT FROM v.version_summary
      AND e.summary IS NOT DISTINCT FROM a.version_summary
      AND e.updated_at = v.version_updated_at AND e.created_at = v.version_created_at
      AND e.created_at = a.version_created_at
      AND e.publication_date = v.version_publication_date AND a.version_publication_date IS NULL
      AND e.cover_id IS NULL AND e.source_date IS NULL AND e.source_modified IS NULL
      AND v.version_cover_id IS NULL AND a.version_cover_id IS NULL
      AND v.version_source_date IS NULL AND a.version_source_date IS NULL
      AND v.version_source_modified IS NULL AND a.version_source_modified IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public._entries_v other WHERE other.parent_id = e.id
          AND other.id <> v.id AND (other.latest IS TRUE OR other.id > v.id
            OR other.version__status IS NULL
            OR (other.version__status = 'draft' AND other.version_publication_date IS NOT NULL)
            OR (other.version__status = 'published' AND other.version_publication_date IS NULL)
            OR other.version_cover_id IS NOT NULL OR other.version_source_date IS NOT NULL
            OR other.version_source_modified IS NOT NULL)
      )
    FOR UPDATE OF e, h, v, a`,
    [key],
  );
  if (result.rowCount === 0 && result.rows.length === 0) return null;
  const row = result.rows[0];
  if (result.rowCount !== 1 || result.rows.length !== 1 || !record(row) ||
      !validId(row.id) || !validId(row.owner_id) || !validId(row.revision) || !validId(row.review_round) ||
      !validId(row.published_revision) || row.published_revision <= row.revision ||
      typeof row.slug !== 'string' || (bySlug ? row.slug !== key : row.id !== key) ||
      typeof row.title !== 'string' || (row.summary !== null && typeof row.summary !== 'string') ||
      (row.kind !== 'page' && row.kind !== 'post')) throw new Error('Publicação incompatível.');
  return { id: row.id, owner_id: row.owner_id, slug: row.slug, title: row.title, summary: row.summary, kind: row.kind, revision: row.revision, review_round: row.review_round, published_revision: row.published_revision, approval_media: row.approval_media };
}

// Recibo administrativo, nunca leitura pública.
export async function readPublication(client: Client, actor: unknown, slug: string, deps: PublicationDependencies) {
  const row = await loadPublication(client, slug, true);
  if (!row || !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id })) return failure(404, 'not_found');
  const current = await deps.currentDraftStructure(client, row.id, row.published_revision);
  const approved = await deps.readDraftStructure(client, row.revision, true);
  if (!isDeepStrictEqual(current, approved) || !(await deps.referencesAllowed(client, row.owner_id, current))) return failure(404, 'not_found');
  const media = await deps.publicationMedia(client, row.owner_id, current);
  if (media === null || !isDeepStrictEqual(media, row.approval_media)) return failure(404, 'not_found');
  const proof = await classifyPublication(client, row, row.published_revision, deps.readDraftStructure);
  if (proof.classification !== 'verified' || !record(proof.receipt.dependencies) || !isDeepStrictEqual(proof.receipt.dependencies.media, media)) return failure(404, 'not_found');
  return { status: 200, body: { id: row.id, slug: row.slug, revision: row.revision, round: row.review_round, publishedRevision: row.published_revision, status: 'published' } };
}

// Retirada preserva o snapshot histórico e não depende da disponibilidade das mídias.
export async function withdrawPublication(client: Client, actor: Actor, data: WithdrawCommand, deps: PublicationDependencies) {
  if (!permitsNativeAction(actor, 'content.publish')) return failure(404, 'not_found');
  const checking = data.command === 'unpublish-check';
  const row = await loadPublication(client, checking ? data.slug : data.id, checking);
  if (!row) return failure(404, 'not_found');
  const current = await deps.currentDraftStructure(client, row.id, row.published_revision);
  const approved = await deps.readDraftStructure(client, row.revision, true);
  if (!isDeepStrictEqual(current, approved)) return failure(409, 'conflict');
  const plan = { id: row.id, slug: row.slug, revision: row.revision, publishedRevision: row.published_revision, round: row.review_round };
  if (checking) return { status: 200, body: plan };
  if (data.revision !== plan.revision || data.publishedRevision !== plan.publishedRevision || data.round !== plan.round) return failure(409, 'conflict');
  const changed = await client.query(
    `UPDATE public.entries SET _status = 'draft', publication_date = NULL,
      updated_at = clock_timestamp() WHERE id = $1 AND _status = 'published'`,
    [row.id],
  );
  const retired = await client.query(
    'UPDATE public._entries_v SET latest = false WHERE id = $1 AND latest IS TRUE',
    [row.published_revision],
  );
  if (changed.rowCount !== 1 || retired.rowCount !== 1) throw new Error('Retirada não confirmada.');
  const revision = await snapshot(client, row.id);
  if (revision <= row.published_revision) throw new Error('Revisão de retirada incompatível.');
  await deps.writeDraftStructure(client, row.id, revision, current);
  const marked = await client.query(
    `UPDATE ntc_security.draft_heads SET revision = $2, review_revision = NULL,
      review_state = 'editing', approval_media = NULL, published_revision = NULL
    WHERE entry_id = $1 AND revision = $3 AND published_revision = $4 AND review_round = $5`,
    [row.id, revision, row.revision, row.published_revision, row.review_round],
  );
  if (marked.rowCount !== 1) throw new Error('Marcador de retirada não confirmado.');
  await recordWithdrawal(client, actor, row, revision);
  await pruneDraftVersions(client, row.id);
  await auditSecurity(client, 'content.unpublish', 'accepted', actor.id, row.id);
  return { status: 200, body: { id: row.id, slug: row.slug, revision, withdrawnRevision: row.published_revision, round: row.review_round, status: 'draft' } };
}
