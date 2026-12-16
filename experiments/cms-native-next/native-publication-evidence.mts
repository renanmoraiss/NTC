import { isDeepStrictEqual } from 'node:util';
import { validId, text } from './native-draft-command.mts';
import type { DraftStructure } from './native-draft-structure-contract.mts';

export type PublicationClient = {
  query(sql: string, values: (number | string | null)[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
};
type MediaEvidence = { id: number; sha256: string };
type PublicationHead = { id: number; owner_id: number; review_round: number; revision: number; published_revision?: number | null };
type ContentRow = { owner_id: unknown; slug: unknown; kind: unknown; title: unknown; summary?: unknown };
type Classification = { classification: 'indeterminate' | 'inconsistent' | 'not_found' } | { classification: 'verified'; receipt: Record<string, unknown> };
type StructureReader = (client: PublicationClient, id: number, version: boolean) => Promise<DraftStructure>;
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const digestValid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// Perfil versionado: representação jsonb textual UTF-8 do PostgreSQL, não JSON arbitrário do cliente.
// Não inclui timestamps mutáveis nem a identidade da versão; estes são colunas do recibo.
function publicationEvidence(row: ContentRow, current: DraftStructure, media: MediaEvidence[]) {
  return {
    content: {
      owner: row.owner_id,
      slug: row.slug,
      kind: row.kind,
      title: row.title,
      summary: row.summary ?? '',
      body: current.body,
      categories: current.categories,
    },
    dependencies: { categories: current.categories, media },
  };
}

// Verificação de evidência histórica; não confunde proveniência com disponibilidade atual.
export async function evidenceVersion(client: PublicationClient, id: number, revision: number) {
  const result = await client.query(
    `SELECT id, version_owner_id AS owner_id, version_slug AS slug,
      version_kind AS kind, version_title AS title, version_summary AS summary,
      version__status AS status, version_publication_date AS published_at, latest,
      version_cover_id AS cover, version_source_date AS source_date,
      version_source_modified AS source_modified
    FROM public._entries_v WHERE parent_id = $1 AND id = $2 FOR SHARE`,
    [id, revision],
  );
  if (result.rowCount === 0 && result.rows.length === 0) return undefined;
  const row = result.rows[0];
  if (result.rowCount !== 1 || result.rows.length !== 1 || !record(row) || row.id !== revision) throw new Error('Evidência editorial incompatível.');
  return row;
}

// O leitor é fixado pelo serviço interno; não é fornecido pelo transporte.
export async function classifyPublication(client: PublicationClient, row: PublicationHead, target: number, readDraftStructure: StructureReader): Promise<Classification> {
  const version = await evidenceVersion(client, row.id, target);
  const result = await client.query(
    `SELECT r.round, r.approved_revision, r.published_revision, r.digest_profile,
      encode(r.content_digest, 'hex') AS digest, r.dependencies,
      w.reopened_revision
    FROM ntc_security.publication_receipts r
    LEFT JOIN ntc_security.publication_withdrawals w
      ON w.entry_id = r.entry_id AND w.round = r.round AND w.published_revision = r.published_revision
    WHERE r.entry_id = $1 AND r.published_revision = $2`,
    [row.id, target],
  );
  const receipt = result.rows[0];
  const inconsistent = { classification: 'inconsistent' } as const;
  if (result.rowCount === 0 && result.rows.length === 0) return { classification: version?.status === 'published' ? 'indeterminate' : 'not_found' };
  if (result.rowCount !== 1 || result.rows.length !== 1 || !record(receipt)) return inconsistent;
  if (!version) return { classification: 'indeterminate' };
  if (version.status !== 'published') return inconsistent;
  const active = row.published_revision === target;
  if (
    receipt.digest_profile !== 'ntc-publication-jsonb-v1' ||
    !validId(receipt.approved_revision) || receipt.published_revision !== target || !digestValid(receipt.digest) ||
    (active
      ? receipt.round !== row.review_round || receipt.approved_revision !== row.revision ||
        receipt.reopened_revision !== null || version.latest !== true
      : !validId(receipt.reopened_revision) || version.latest !== false)
  ) return inconsistent;
  const approved = await evidenceVersion(client, row.id, receipt.approved_revision);
  if (!approved) return { classification: 'indeterminate' };
  if (approved.status !== 'draft' || approved.published_at !== null ||
    approved.latest !== false || !version.published_at) return inconsistent;
  const dependencies = receipt.dependencies;
  if (!record(dependencies) || !Array.isArray(dependencies.media)) return inconsistent;
  const media: MediaEvidence[] = [];
  for (const item of dependencies.media as unknown[]) {
    if (!record(item) || !validId(item.id) || !digestValid(item.sha256) || (media.length > 0 && item.id <= (media.at(-1)?.id ?? 0))) return inconsistent;
    media.push({ id: item.id, sha256: item.sha256 });
  }
  for (const snapshot of [version, approved]) {
    if (!validId(snapshot.id) || snapshot.owner_id !== row.owner_id || snapshot.slug !== version.slug ||
      snapshot.kind !== version.kind || snapshot.cover !== null ||
      snapshot.source_date !== null || snapshot.source_modified !== null ||
      !text(snapshot.title, 300, true) || !text(snapshot.summary ?? '', 600)) return inconsistent;
    let structure: DraftStructure;
    try {
      structure = await readDraftStructure(client, snapshot.id, true);
    } catch (error) {
      if (error instanceof Error && error.message === 'Estrutura editorial incompatível.') return inconsistent;
      throw error;
    }
    const ids = [...new Set(structure.body.filter((block) => block.blockType === 'image')
      .map((block) => block.media))].sort((a, b) => a - b);
    if (!isDeepStrictEqual(ids, media.map((item) => item.id))) return inconsistent;
    const evidence = publicationEvidence({ owner_id: snapshot.owner_id, slug: snapshot.slug, kind: snapshot.kind, title: snapshot.title, summary: snapshot.summary }, structure, media);
    if (!isDeepStrictEqual(evidence.dependencies, dependencies)) return inconsistent;
    const digest = await client.query(
      "SELECT encode(sha256(convert_to(($1::jsonb)::text, 'UTF8')), 'hex') AS digest",
      [JSON.stringify(evidence.content)],
    );
    const hashed = digest.rows[0];
    if (digest.rowCount !== 1 || digest.rows.length !== 1 || !record(hashed) || hashed.digest !== receipt.digest) return inconsistent;
  }
  return { classification: 'verified', receipt };
}

export async function recordPublication(client: PublicationClient, actor: { id: number }, row: PublicationHead & ContentRow, revision: number, current: DraftStructure, media: MediaEvidence[]): Promise<void> {
  const { content, dependencies } = publicationEvidence(row, current, media);
  const inserted = await client.query(
    `INSERT INTO ntc_security.publication_receipts
      (entry_id, round, approved_revision, published_revision, publisher_id, content_digest, dependencies)
    VALUES ($1, $2, $3, $4, $5, sha256(convert_to(($6::jsonb)::text, 'UTF8')), $7::jsonb)`,
    [row.id, row.review_round, row.revision, revision, actor.id, JSON.stringify(content), JSON.stringify(dependencies)],
  );
  if (inserted.rowCount !== 1) throw new Error('Recibo de publicação não confirmado.');
}

export async function recordWithdrawal(client: PublicationClient, actor: { id: number }, row: PublicationHead, revision: number): Promise<void> {
  const inserted = await client.query(
    `INSERT INTO ntc_security.publication_withdrawals
      (entry_id, round, published_revision, reopened_revision, actor_id)
    SELECT entry_id, round, published_revision, $4, $5
    FROM ntc_security.publication_receipts
    WHERE entry_id = $1 AND round = $2 AND published_revision = $3`,
    [row.id, row.review_round, row.published_revision ?? null, revision, actor.id],
  );
  // Legado sem recibo não ganha evidência retroativa; a retirada segura continua possível.
  if (inserted.rowCount !== 0 && inserted.rowCount !== 1) throw new Error('Recibo de retirada incompatível.');
}
