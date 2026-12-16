import { permitsNativeAction } from './native-access-policy.mts';
import { validId, text } from './native-draft-command.mts';
import { project, readHistory } from './native-draft-history.mts';
import { classifyPublication, evidenceVersion, type PublicationClient } from './native-publication-evidence.mts';
import type { DraftStructure } from './native-draft-structure-contract.mts';

export type EditorialReadClient = { query(sql: string, values: (number | string | null | number[])[]): Promise<{ rows: unknown[]; rowCount: number | null }> };
type Head = { id: number; owner_id: number; revision: number; review_round: number; published_revision?: number | null };
type ComparisonHead = Head & Parameters<typeof project>[0];
type StructureReader = (client: PublicationClient, id: number, version: boolean) => Promise<DraftStructure>;
type ReferencesReader = (client: EditorialReadClient, owner: number, structure: DraftStructure) => Promise<boolean>;
type Classification = Exclude<Awaited<ReturnType<typeof classifyPublication>>['classification'], 'not_found'>;
type PublicationItem = { publishedRevision: number; classification: Classification; current: boolean };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const notFound = () => ({ status: 404 as const, body: { error: 'not_found' as const } });
const incompatible = () => new Error('Histórico de publicação incompatível.');

// A autorização precede qualquer leitura de versões ou recibos, sob o lock existente.
async function publicationHead(client: PublicationClient, actor: unknown, id: number): Promise<Head | null> {
  const result = await client.query(
    `SELECT e.id, e.owner_id, h.revision, h.review_round, h.published_revision
    FROM public.entries e JOIN ntc_security.draft_heads h ON h.entry_id = e.id
    WHERE e.id = $1 FOR UPDATE OF e, h`,
    [id],
  );
  const row = result.rows[0];
  if (!record(row) || !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id })) return null;
  if (result.rowCount !== 1 || result.rows.length !== 1 || row.id !== id ||
      !validId(row.id) || !validId(row.owner_id) || !validId(row.revision) ||
      (row.review_round !== 0 && !validId(row.review_round)) ||
      (row.published_revision !== null && !validId(row.published_revision))) throw incompatible();
  return { id: row.id, owner_id: row.owner_id, revision: row.revision, review_round: row.review_round, published_revision: row.published_revision };
}

// Cursor descendente: zero inicia a consulta; incluir versões sem recibo e recibos órfãos.
export async function readPublicationHistory(client: PublicationClient, actor: unknown, data: { id: number; before: number }, readStructure: StructureReader) {
  const row = await publicationHead(client, actor, data.id);
  if (!row) return notFound();
  const candidates = await client.query(
    `SELECT candidate.id FROM (
      SELECT id FROM public._entries_v
      WHERE parent_id = $1 AND version__status = 'published' AND ($2 = 0 OR id < $2)
      UNION
      SELECT published_revision AS id FROM ntc_security.publication_receipts
      WHERE entry_id = $1 AND ($2 = 0 OR published_revision < $2)
    ) candidate ORDER BY candidate.id DESC LIMIT 6`,
    [row.id, data.before],
  );
  if (candidates.rowCount !== candidates.rows.length || candidates.rows.length > 6) throw incompatible();
  const ids: number[] = [];
  let previous = data.before === 0 ? Infinity : data.before;
  for (const candidate of candidates.rows) {
    if (!record(candidate) || !validId(candidate.id) || candidate.id >= previous) throw incompatible();
    ids.push(candidate.id);
    previous = candidate.id;
  }
  const docs: PublicationItem[] = [];
  for (const id of ids.slice(0, 5)) {
    const proof = await classifyPublication(client, row, id, readStructure);
    docs.push({ publishedRevision: id, classification: proof.classification === 'not_found' ? 'indeterminate' : proof.classification, current: row.published_revision === id });
  }
  return { status: 200 as const, body: { id: row.id, docs, next: ids.length > 5 ? docs[4]?.publishedRevision ?? null : null } };
}

export async function readProvenance(client: PublicationClient, actor: unknown, data: { id: number; target: number }, readStructure: StructureReader) {
  const row = await publicationHead(client, actor, data.id);
  if (!row) return notFound();
  const { classification } = await classifyPublication(client, row, data.target, readStructure);
  if (classification === 'not_found') return notFound();
  return { status: 200 as const, body: { id: row.id, publishedRevision: data.target, classification } };
}

// O chamador mantém autorização e lock do rascunho; os leitores são internos.
export async function readComparison(client: EditorialReadClient, row: ComparisonHead, current: DraftStructure, target: number, actor: unknown, readStructure: StructureReader, referencesAllowed: ReferencesReader) {
  const history = await readHistory(client, row, actor);
  const recent = history.versions.some((item) => item.revision === target);
  const version = await evidenceVersion(client, row.id, target);
  if (!version || version.latest !== false || version.owner_id !== row.owner_id ||
    version.slug !== row.slug || version.kind !== row.kind ||
    version.cover !== null || version.source_date !== null || version.source_modified !== null ||
    !text(version.title, 300, true)) return notFound();
  // Fora da janela, somente publicação efetivamente comprovada pode ser recuperada.
  if (!recent && version.status !== 'published') return notFound();
  const proof = await classifyPublication(client, row, target, readStructure);
  if ((version.status === 'published' || proof.classification !== 'not_found') && proof.classification !== 'verified') return notFound();
  const summary = version.summary ?? '';
  if (!text(summary, 600) || !text(row.summary ?? '', 600)) throw new Error('Versão editorial incompatível.');
  const previous = await readStructure(client, target, true);
  if (!(await referencesAllowed(client, row.owner_id, previous))) return notFound();
  return { status: 200 as const, body: {
    current: project(row, current, row.revision, actor),
    previous: project({ ...row, title: version.title, summary, review_state: 'editing', review_round: 0 }, previous, target),
  } };
}
