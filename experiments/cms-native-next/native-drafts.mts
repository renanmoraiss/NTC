import { isDeepStrictEqual } from 'node:util';
import { validEditorialSlug as validSlug } from '../cms-content/editorial-routes.mts';
import { permitsNativeAction } from '../cms-identity/native-access-policy.mts';
import type { NativeAction, NativeMfaActor } from '../cms-identity/native-access-policy.mts';
import { auditSecurity } from '../cms-identity/native-security-events.mts';
import {
  DRAFT_MAX_BLOCKS,
  DRAFT_MAX_CATEGORIES,
  validDraftStructure,
  validReferenceId as validId,
} from './native-draft-structure-contract.mts';
import type { DraftStructure } from './native-draft-structure-contract.mts';
import {
  currentDraftStructure,
  publicationMedia,
  readDraftStructure,
  readEligibleMedia,
  referencesAllowed,
  repairBlockedReferences,
  writeDraftStructure,
} from './native-draft-structure.mts';

type Client = {
  query(
    sql: string,
    values: (number | string | null | number[])[],
  ): Promise<{
    rowCount: number | null;
    rows: unknown[];
  }>;
};
type Actor = NativeMfaActor & { id: number };
type EntryKind = 'page' | 'post';
type ReviewState = 'editing' | 'submitted' | 'approved' | 'rejected';
type Revision = { id: number; revision: number };
type Cycle = Revision & { round: number };
type WriteFields = { title: string; summary: string } & (
  DraftStructure | { body?: never; categories?: never }
);
type DraftCommand =
  | { command: 'session-check' }
  | { command: 'get'; slug: string }
  | { command: 'repair-check'; slug: string }
  | { command: 'publish-check'; slug: string }
  | { command: 'publication'; slug: string }
  | { command: 'unpublish-check'; slug: string }
  | { command: 'return-check'; slug: string }
  | ({ command: 'publish'; confirmed: true } & Cycle)
  | ({ command: 'return'; confirmed: true } & Cycle)
  | ({ command: 'unpublish'; confirmed: true; publishedRevision: number } & Cycle)
  | ({
      command: 'repair';
      confirmed: true;
      positions: number[];
      categoryPositions: number[];
    } & Cycle)
  | { command: 'publication-history'; id: number; before: number }
  | { command: 'publication-provenance'; id: number; target: number }
  | ({ command: 'history' } & Revision)
  | ({ command: 'media'; after: number } & Cycle)
  | ({ command: 'preview' | 'submit' } & Cycle)
  | ({ command: 'decide'; decision: 'approve' | 'reject' } & Cycle)
  | ({ command: 'compare' | 'restore'; target: number } & Revision)
  | ({ command: 'create'; slug: string; kind: EntryKind } & WriteFields)
  | ({ command: 'update' } & Revision & WriteFields);
type Failure = {
  status: 400 | 404 | 409;
  body: { error: 'invalid_reference' | 'not_found' | 'conflict' };
};
type EditorialResult = Failure | { status: 200; body: object };
type DraftResult = EditorialResult | { status: 201; body: object } | false;
type EntryRow = {
  id: number;
  slug: string;
  title: string;
  kind: EntryKind;
  summary: string | null;
};
type ReviewRow = { review_state?: ReviewState; review_round?: number };
type PublicationHead = {
  id: number;
  owner_id: number;
  revision: number;
  review_round: number;
  published_revision: number | null;
};
type DraftRow = EntryRow &
  Omit<PublicationHead, 'published_revision'> & {
    review_state: ReviewState;
    review_revision: number | null;
    approval_media: unknown;
  };
type PublishedRow = EntryRow &
  PublicationHead & { published_revision: number; approval_media: unknown };
type MediaEvidence = NonNullable<Awaited<ReturnType<typeof publicationMedia>>>;
type PublicationProof =
  | { classification: 'not_found' | 'indeterminate' | 'inconsistent' }
  | { classification: 'verified'; media: MediaEvidence };

const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = (value: Record<string, unknown>, keys: string) =>
  Object.keys(value).sort().join(',') === keys;
const validKind = (value: unknown): value is EntryKind => value === 'page' || value === 'post';
const validRound = (value: unknown): value is number => value === 0 || validId(value);

const text = (value: unknown, max: number, required = false): value is string =>
  typeof value === 'string' &&
  value === value.trim() &&
  value.length <= max &&
  (!required || value.length > 0) &&
  !Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });

function commandStructure(data: WriteFields): DraftStructure | null {
  return data.body && data.categories ? { body: data.body, categories: data.categories } : null;
}

function fieldsWithStructure(data: Record<string, unknown>, keys: string): boolean {
  if (!Object.hasOwn(data, 'body') && !Object.hasOwn(data, 'categories')) return fields(data, keys);
  return (
    fields(data, 'body,categories,' + keys) &&
    validDraftStructure({ body: data.body, categories: data.categories })
  );
}

function validPositions(positions: unknown, max: number): positions is number[] {
  if (!Array.isArray(positions) || positions.length > max) return false;
  const values: unknown[] = positions;
  return values.every((position, index) => {
    const previous = values[index - 1];
    return (
      validId(position) &&
      position <= max &&
      (index === 0 || (typeof previous === 'number' && position > previous))
    );
  });
}

export function validDraftCommand(data: unknown): data is DraftCommand {
  if (!isRow(data)) return false;
  // Respondido exclusivamente pela fronteira HTTP, sob autorização e lock de sessão.
  if (data.command === 'session-check') return fields(data, 'command');
  const bySlug = [
    'get',
    'repair-check',
    'publish-check',
    'publication',
    'unpublish-check',
    'return-check',
  ];
  if (bySlug.some((command) => command === data.command)) {
    return fields(data, 'command,slug') && validSlug(data.slug);
  }
  if (data.command === 'unpublish') {
    return (
      fields(data, 'command,confirmed,id,publishedRevision,revision,round') &&
      data.confirmed === true &&
      validId(data.id) &&
      validId(data.revision) &&
      validId(data.publishedRevision) &&
      data.publishedRevision > data.revision &&
      validId(data.round)
    );
  }
  if (data.command === 'publish' || data.command === 'return') {
    return (
      fields(data, 'command,confirmed,id,revision,round') &&
      data.confirmed === true &&
      validId(data.id) &&
      validId(data.revision) &&
      validId(data.round)
    );
  }
  if (data.command === 'repair') {
    return (
      fields(data, 'categoryPositions,command,confirmed,id,positions,revision,round') &&
      data.confirmed === true &&
      validId(data.id) &&
      validId(data.revision) &&
      validRound(data.round) &&
      validPositions(data.positions, DRAFT_MAX_BLOCKS) &&
      validPositions(data.categoryPositions, DRAFT_MAX_CATEGORIES) &&
      data.positions.length + data.categoryPositions.length > 0
    );
  }
  if (data.command === 'publication-history') {
    return fields(data, 'before,command,id') && validId(data.id) && validRound(data.before);
  }
  if (data.command === 'publication-provenance') {
    return fields(data, 'command,id,target') && validId(data.id) && validId(data.target);
  }
  if (data.command === 'history') {
    return fields(data, 'command,id,revision') && validId(data.id) && validId(data.revision);
  }
  if (data.command === 'media') {
    return (
      fields(data, 'after,command,id,revision,round') &&
      validId(data.id) &&
      validId(data.revision) &&
      validRound(data.round) &&
      validRound(data.after)
    );
  }
  if (data.command === 'preview' || data.command === 'submit' || data.command === 'decide') {
    const deciding = data.command === 'decide';
    const keys = deciding ? 'command,decision,id,revision,round' : 'command,id,revision,round';
    return (
      fields(data, keys) &&
      validId(data.id) &&
      validId(data.revision) &&
      validRound(data.round) &&
      (!deciding ||
        (validId(data.round) && (data.decision === 'approve' || data.decision === 'reject')))
    );
  }
  if (data.command === 'compare' || data.command === 'restore') {
    return (
      fields(data, 'command,id,revision,target') &&
      validId(data.id) &&
      validId(data.revision) &&
      validId(data.target) &&
      data.target < data.revision
    );
  }
  if (!text(data.title, 300, true) || !text(data.summary, 600)) return false;
  if (data.command === 'create') {
    return (
      fieldsWithStructure(data, 'command,kind,slug,summary,title') &&
      validSlug(data.slug) &&
      validKind(data.kind)
    );
  }
  return (
    data.command === 'update' &&
    fieldsWithStructure(data, 'command,id,revision,summary,title') &&
    validId(data.id) &&
    validId(data.revision)
  );
}

const failure = (status: Failure['status'], error: Failure['body']['error']): Failure => ({
  status,
  body: { error },
});

function isEntry(row: unknown): row is EntryRow & Record<string, unknown> {
  return (
    isRow(row) &&
    validId(row.id) &&
    typeof row.slug === 'string' &&
    typeof row.title === 'string' &&
    validKind(row.kind) &&
    (row.summary === null || typeof row.summary === 'string')
  );
}

function isHead(row: unknown): row is PublicationHead & Record<string, unknown> {
  return (
    isRow(row) &&
    validId(row.id) &&
    validId(row.owner_id) &&
    validId(row.revision) &&
    validRound(row.review_round) &&
    (row.published_revision === null || validId(row.published_revision))
  );
}

function isDraftRow(row: unknown): row is DraftRow {
  return (
    isEntry(row) &&
    validId(row.owner_id) &&
    validId(row.revision) &&
    validRound(row.review_round) &&
    (row.review_revision === null || validId(row.review_revision)) &&
    (row.review_state === 'editing' ||
      row.review_state === 'submitted' ||
      row.review_state === 'approved' ||
      row.review_state === 'rejected')
  );
}

function isPublishedRow(row: unknown): row is PublishedRow {
  return isEntry(row) && isHead(row) && validId(row.published_revision);
}

function reviewInfo(row: ReviewRow, actor?: Actor) {
  return {
    reviewState: row.review_state ?? 'editing',
    reviewRound: row.review_round ?? 0,
    reviewAllowed: row.review_state === 'submitted' && permitsNativeAction(actor, 'review.decide'),
  };
}

function project(
  row: EntryRow & ReviewRow,
  structure: DraftStructure,
  revision: number,
  actor?: Actor,
) {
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

// Janela de trabalho limitada; evidência de publicação não concorre com a poda.
async function pruneDraftVersions(client: Client, id: number) {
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

async function readHistory(client: Client, row: DraftRow, actor?: Actor) {
  const result = await client.query(
    `SELECT id, version_title AS title, latest, version_owner_id AS owner_id,
      version_slug AS slug, version_kind AS kind
    FROM public._entries_v WHERE parent_id = $1 ORDER BY id DESC LIMIT 10 FOR SHARE`,
    [row.id],
  );
  if (result.rows.length === 0 || result.rows.length > 10) {
    throw new Error('Histórico editorial incompatível.');
  }
  const versions = result.rows.map((version, index) => {
    if (
      !isRow(version) ||
      !validId(version.id) ||
      version.owner_id !== row.owner_id ||
      version.slug !== row.slug ||
      version.kind !== row.kind ||
      !text(version.title, 300, true) ||
      (index === 0
        ? version.id !== row.revision || version.latest !== true
        : version.latest === true)
    )
      throw new Error('Histórico editorial incompatível.');
    return { revision: version.id, title: version.title };
  });
  return {
    id: row.id,
    revision: row.revision,
    ...reviewInfo(row, actor),
    versions,
  };
}

async function readComparison(
  client: Client,
  row: DraftRow,
  current: DraftStructure,
  target: number,
  actor?: Actor,
) {
  const history = await readHistory(client, row, actor);
  const recent = history.versions.some((item) => item.revision === target);
  const version = await evidenceVersion(client, row.id, target);
  if (
    !version ||
    version.latest !== false ||
    version.owner_id !== row.owner_id ||
    version.slug !== row.slug ||
    version.kind !== row.kind ||
    version.cover !== null ||
    version.source_date !== null ||
    version.source_modified !== null ||
    !text(version.title, 300, true)
  )
    return failure(404, 'not_found');
  // Fora da janela, somente publicação efetivamente comprovada pode ser recuperada.
  if (!recent && version.status !== 'published') return failure(404, 'not_found');
  const proof = await classifyPublication(client, row, target);
  if (
    (version.status === 'published' || proof.classification !== 'not_found') &&
    proof.classification !== 'verified'
  ) {
    return failure(404, 'not_found');
  }
  const summary = version.summary ?? '';
  if (!text(summary, 600) || !text(row.summary ?? '', 600)) {
    throw new Error('Versão editorial incompatível.');
  }
  const previous = await readDraftStructure(client, target, true);
  if (!(await referencesAllowed(client, row.owner_id, previous))) {
    return failure(404, 'not_found');
  }
  return {
    status: 200 as const,
    body: {
      current: project(row, current, row.revision, actor),
      previous: project(
        { ...row, title: version.title, summary, review_state: 'editing', review_round: 0 },
        previous,
        target,
      ),
    },
  };
}

async function snapshot(client: Client, id: number) {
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
  const revision = isRow(row) ? row.id : undefined;
  if (result.rowCount !== 1 || !validId(revision)) {
    throw new Error('Versão editorial não confirmada.');
  }
  return revision;
}

// Perfil versionado: representação jsonb textual UTF-8 do PostgreSQL, não JSON arbitrário do cliente.
// Não inclui timestamps mutáveis nem a identidade da versão; estes são colunas do recibo.
function publicationEvidence(
  row: Omit<EntryRow, 'id'> & { owner_id: number },
  current: DraftStructure,
  media: MediaEvidence,
) {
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

function validMediaEvidence(media: unknown): media is MediaEvidence {
  if (!Array.isArray(media)) return false;
  const items: unknown[] = media;
  let previous = 0;
  return items.every((item) => {
    if (
      !isRow(item) ||
      !validId(item.id) ||
      item.id <= previous ||
      typeof item.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(item.sha256)
    )
      return false;
    previous = item.id;
    return true;
  });
}

// Verificação de evidência histórica; não confunde proveniência com disponibilidade atual.
async function evidenceVersion(
  client: Client,
  id: number,
  revision: number,
): Promise<(Record<string, unknown> & { id: number }) | undefined> {
  const result = await client.query(
    `SELECT id, version_owner_id AS owner_id, version_slug AS slug,
      version_kind AS kind, version_title AS title, version_summary AS summary,
      version__status AS status, version_publication_date AS published_at, latest,
      version_cover_id AS cover, version_source_date AS source_date,
      version_source_modified AS source_modified
    FROM public._entries_v WHERE parent_id = $1 AND id = $2 FOR SHARE`,
    [id, revision],
  );
  const row = result.rows[0];
  if (row === undefined) return undefined;
  if (!isRow(row) || !validId(row.id)) throw new Error('Versão editorial incompatível.');
  return { ...row, id: row.id };
}

async function classifyPublication(
  client: Client,
  row: PublicationHead | DraftRow,
  target: number,
): Promise<PublicationProof> {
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
  if (!receipt)
    return { classification: version?.status === 'published' ? 'indeterminate' : 'not_found' };
  if (!version) return { classification: 'indeterminate' };
  if (version.status !== 'published') return { classification: 'inconsistent' };
  const active = 'published_revision' in row && row.published_revision === target;
  const inconsistent = { classification: 'inconsistent' } as const;
  if (
    !isRow(receipt) ||
    !validId(receipt.approved_revision) ||
    receipt.digest_profile !== 'ntc-publication-jsonb-v1' ||
    (active
      ? receipt.round !== row.review_round ||
        receipt.approved_revision !== row.revision ||
        receipt.reopened_revision !== null ||
        version.latest !== true
      : !validId(receipt.reopened_revision) || version.latest !== false)
  )
    return inconsistent;
  const approved = await evidenceVersion(client, row.id, receipt.approved_revision);
  if (!approved) return { classification: 'indeterminate' };
  if (
    approved.status !== 'draft' ||
    approved.published_at !== null ||
    approved.latest !== false ||
    !version.published_at
  )
    return inconsistent;
  if (!isRow(receipt.dependencies) || !validMediaEvidence(receipt.dependencies.media))
    return inconsistent;
  const media = receipt.dependencies.media;
  for (const snapshot of [version, approved]) {
    const summary = snapshot.summary ?? '';
    if (
      snapshot.owner_id !== row.owner_id ||
      typeof snapshot.slug !== 'string' ||
      snapshot.slug !== version.slug ||
      !validKind(snapshot.kind) ||
      snapshot.kind !== version.kind ||
      snapshot.cover !== null ||
      snapshot.source_date !== null ||
      snapshot.source_modified !== null ||
      !text(snapshot.title, 300, true) ||
      !text(summary, 600)
    )
      return inconsistent;
    let structure;
    try {
      structure = await readDraftStructure(client, snapshot.id, true);
    } catch (error) {
      if (error instanceof Error && error.message === 'Estrutura editorial incompatível.')
        return inconsistent;
      throw error;
    }
    const ids = [
      ...new Set(
        structure.body.filter((block) => block.blockType === 'image').map((block) => block.media),
      ),
    ].sort((a, b) => a - b);
    if (
      !isDeepStrictEqual(
        ids,
        media.map((item) => item.id),
      )
    )
      return inconsistent;
    const evidence = publicationEvidence(
      {
        owner_id: row.owner_id,
        slug: snapshot.slug,
        kind: snapshot.kind,
        title: snapshot.title,
        summary,
      },
      structure,
      media,
    );
    if (!isDeepStrictEqual(evidence.dependencies, receipt.dependencies)) return inconsistent;
    const digest = await client.query(
      "SELECT encode(sha256(convert_to(($1::jsonb)::text, 'UTF8')), 'hex') AS digest",
      [JSON.stringify(evidence.content)],
    );
    const computed = digest.rows[0];
    if (!isRow(computed)) throw new Error('Digest de publicação não confirmado.');
    if (computed.digest !== receipt.digest) return inconsistent;
  }
  return { classification: 'verified', media };
}

// Cursor descendente por ID da versão: zero inicia uma consulta; próximos IDs são estritamente menores.
async function readPublicationHistory(
  client: Client,
  actor: Actor,
  data: { id: number; before: number },
): Promise<EditorialResult> {
  const result = await client.query(
    `SELECT e.id, e.owner_id, h.revision, h.review_round, h.published_revision
    FROM public.entries e JOIN ntc_security.draft_heads h ON h.entry_id = e.id
    WHERE e.id = $1 FOR UPDATE OF e, h`,
    [data.id],
  );
  const row = result.rows[0];
  if (!isHead(row) || !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id })) {
    return failure(404, 'not_found');
  }
  // Incluir versões publicadas sem recibo e recibos cuja versão já não existe.
  // A página não expõe conteúdo, hashes, usuários ou dependências.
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
  const docs = [];
  for (const candidate of candidates.rows.slice(0, 5)) {
    if (!isRow(candidate) || !validId(candidate.id))
      throw new Error('Histórico de publicações incompatível.');
    const { id } = candidate;
    const proof = await classifyPublication(client, row, id);
    docs.push({
      publishedRevision: id,
      classification: proof.classification === 'not_found' ? 'indeterminate' : proof.classification,
      current: row.published_revision === id,
    });
  }
  return {
    status: 200,
    body: {
      id: row.id,
      docs,
      next: candidates.rows.length > 5 ? (docs[4]?.publishedRevision ?? null) : null,
    },
  };
}

async function readProvenance(
  client: Client,
  actor: Actor,
  data: { id: number; target: number },
): Promise<EditorialResult> {
  const result = await client.query(
    `SELECT e.id, e.owner_id, h.revision, h.review_round, h.published_revision
    FROM public.entries e JOIN ntc_security.draft_heads h ON h.entry_id = e.id
    WHERE e.id = $1 FOR UPDATE OF e, h`,
    [data.id],
  );
  const row = result.rows[0];
  if (!isHead(row) || !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id })) {
    return failure(404, 'not_found');
  }
  const { classification } = await classifyPublication(client, row, data.target);
  if (classification === 'not_found') return failure(404, 'not_found');
  return { status: 200, body: { id: row.id, publishedRevision: data.target, classification } };
}

async function recordPublication(
  client: Client,
  actor: Actor,
  row: DraftRow,
  revision: number,
  current: DraftStructure,
  media: MediaEvidence,
) {
  const { content, dependencies } = publicationEvidence(row, current, media);
  const inserted = await client.query(
    `INSERT INTO ntc_security.publication_receipts
      (entry_id, round, approved_revision, published_revision, publisher_id, content_digest, dependencies)
    VALUES ($1, $2, $3, $4, $5, sha256(convert_to(($6::jsonb)::text, 'UTF8')), $7::jsonb)`,
    [
      row.id,
      row.review_round,
      row.revision,
      revision,
      actor.id,
      JSON.stringify(content),
      JSON.stringify(dependencies),
    ],
  );
  if (inserted.rowCount !== 1) throw new Error('Recibo de publicação não confirmado.');
}

async function recordWithdrawal(client: Client, actor: Actor, row: PublishedRow, revision: number) {
  const inserted = await client.query(
    `INSERT INTO ntc_security.publication_withdrawals
      (entry_id, round, published_revision, reopened_revision, actor_id)
    SELECT entry_id, round, published_revision, $4, $5
    FROM ntc_security.publication_receipts
    WHERE entry_id = $1 AND round = $2 AND published_revision = $3`,
    [row.id, row.review_round, row.published_revision, revision, actor.id],
  );
  // Legado sem recibo não ganha evidência retroativa; a retirada segura continua possível.
  if (inserted.rowCount !== null && inserted.rowCount > 1)
    throw new Error('Recibo de retirada incompatível.');
}

async function publishDraft(
  client: Client,
  actor: Actor,
  row: DraftRow,
  current: DraftStructure,
  data: { command: 'publish-check' } | { command: 'publish'; round: number },
): Promise<EditorialResult> {
  if (
    !validSlug(row.slug) ||
    row.review_state !== 'approved' ||
    row.review_revision !== row.revision ||
    !validId(row.review_round) ||
    row.approval_media === null ||
    !text(row.title, 300, true) ||
    !text(row.summary ?? '', 600)
  ) {
    return failure(409, 'conflict');
  }
  const media = await publicationMedia(client, row.owner_id, current);
  if (media === null || !isDeepStrictEqual(media, row.approval_media)) {
    return failure(409, 'conflict');
  }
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
  if (changed.rowCount !== 1 || retired.rowCount !== 1) {
    throw new Error('Publicação não confirmada.');
  }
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
  const published = version.rows[0];
  const revision = isRow(published) ? published.id : undefined;
  if (version.rowCount !== 1 || !validId(revision) || revision <= row.revision) {
    throw new Error('Versão publicada não confirmada.');
  }
  await writeDraftStructure(client, row.id, revision, current);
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
async function loadPublication(client: Client, key: string | number, bySlug: boolean) {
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
  const row = result.rows[0];
  if (row === undefined) return undefined;
  if (!isPublishedRow(row)) throw new Error('Publicação incompatível.');
  return row;
}

// Recibo administrativo, nunca leitura pública.
async function readPublication(
  client: Client,
  actor: Actor,
  slug: string,
): Promise<EditorialResult> {
  const row = await loadPublication(client, slug, true);
  if (!row || !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id })) {
    return failure(404, 'not_found');
  }
  const current = await currentDraftStructure(client, row.id, row.published_revision);
  const approved = await readDraftStructure(client, row.revision, true);
  if (
    !isDeepStrictEqual(current, approved) ||
    !(await referencesAllowed(client, row.owner_id, current))
  ) {
    return failure(404, 'not_found');
  }
  const media = await publicationMedia(client, row.owner_id, current);
  if (media === null || !isDeepStrictEqual(media, row.approval_media)) {
    return failure(404, 'not_found');
  }
  const proof = await classifyPublication(client, row, row.published_revision);
  if (proof.classification !== 'verified' || !isDeepStrictEqual(proof.media, media)) {
    return failure(404, 'not_found');
  }
  return {
    status: 200,
    body: {
      id: row.id,
      slug: row.slug,
      revision: row.revision,
      round: row.review_round,
      publishedRevision: row.published_revision,
      status: 'published',
    },
  };
}

// Retirada preserva o snapshot histórico e não depende da disponibilidade das mídias.
async function withdrawPublication(
  client: Client,
  actor: Actor,
  data:
    | { command: 'unpublish-check'; slug: string }
    | ({ command: 'unpublish'; publishedRevision: number } & Cycle),
): Promise<EditorialResult> {
  if (!permitsNativeAction(actor, 'content.publish')) return failure(404, 'not_found');
  const checking = data.command === 'unpublish-check';
  const row = await loadPublication(client, checking ? data.slug : data.id, checking);
  if (!row) return failure(404, 'not_found');
  const current = await currentDraftStructure(client, row.id, row.published_revision);
  const approved = await readDraftStructure(client, row.revision, true);
  if (!isDeepStrictEqual(current, approved)) return failure(409, 'conflict');
  const plan = {
    id: row.id,
    slug: row.slug,
    revision: row.revision,
    publishedRevision: row.published_revision,
    round: row.review_round,
  };
  if (checking) return { status: 200, body: plan };
  if (
    data.revision !== plan.revision ||
    data.publishedRevision !== plan.publishedRevision ||
    data.round !== plan.round
  ) {
    return failure(409, 'conflict');
  }
  const changed = await client.query(
    `UPDATE public.entries SET _status = 'draft', publication_date = NULL,
      updated_at = clock_timestamp() WHERE id = $1 AND _status = 'published'`,
    [row.id],
  );
  const retired = await client.query(
    'UPDATE public._entries_v SET latest = false WHERE id = $1 AND latest IS TRUE',
    [row.published_revision],
  );
  if (changed.rowCount !== 1 || retired.rowCount !== 1) {
    throw new Error('Retirada não confirmada.');
  }
  const revision = await snapshot(client, row.id);
  if (revision <= row.published_revision) throw new Error('Revisão de retirada incompatível.');
  await writeDraftStructure(client, row.id, revision, current);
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
  return {
    status: 200,
    body: {
      id: row.id,
      slug: row.slug,
      revision,
      withdrawnRevision: row.published_revision,
      round: row.review_round,
      status: 'draft',
    },
  };
}

export async function runDraftCommand(
  client: Client,
  actor: Actor,
  data: unknown,
): Promise<DraftResult> {
  if (!validDraftCommand(data) || !permitsNativeAction(actor, 'admin.access')) return false;
  if (data.command === 'session-check') return failure(404, 'not_found');
  if (data.command === 'create') {
    if (!permitsNativeAction(actor, 'draft.create')) return false;
    const structure = commandStructure(data) ?? { body: [], categories: [] };
    if (!(await referencesAllowed(client, actor.id, structure))) {
      return failure(400, 'invalid_reference');
    }
    const result = await client.query(
      `INSERT INTO public.entries (owner_id, slug, title, kind, summary, _status)
      VALUES ($1, $2, $3, $4, $5, 'draft') ON CONFLICT (slug) DO NOTHING
      RETURNING id, slug, title, kind, summary`,
      [actor.id, data.slug, data.title, data.kind, data.summary],
    );
    if (result.rowCount === 0) return failure(409, 'conflict');
    const row = result.rows[0];
    if (!isEntry(row)) throw new Error('Rascunho não confirmado.');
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

  if (data.command === 'publication-history') return readPublicationHistory(client, actor, data);
  if (data.command === 'publication-provenance') return readProvenance(client, actor, data);
  if (data.command === 'publication') return readPublication(client, actor, data.slug);
  if (data.command === 'unpublish-check' || data.command === 'unpublish') {
    return withdrawPublication(client, actor, data);
  }
  const bySlug =
    data.command === 'get' ||
    data.command === 'repair-check' ||
    data.command === 'publish-check' ||
    data.command === 'return-check';
  const repairing = data.command === 'repair';
  const checkingRepair = data.command === 'repair-check';
  const lookup = bySlug ? 'e.slug = $1' : 'e.id = $1';
  const key = bySlug ? data.slug : data.id;
  const result = await client.query(load + ' AND ' + lookup + ' FOR UPDATE OF e, h, v', [key]);
  const row = result.rows[0];
  const restoring = data.command === 'restore';
  let action: NativeAction = 'draft.read';
  if (['update', 'media', 'repair', 'repair-check'].includes(data.command) || restoring) {
    action = 'draft.update';
  }
  if (data.command === 'submit') action = 'draft.submit';
  if (['decide', 'return-check', 'return'].includes(data.command)) action = 'review.decide';
  if (['publish', 'publish-check'].includes(data.command)) action = 'content.publish';
  if (!isRow(row) || !permitsNativeAction(actor, action, { ownerId: row.owner_id })) {
    return failure(404, 'not_found');
  }
  if (!isDraftRow(row)) throw new Error('Rascunho incompatível.');
  if (!bySlug && row.revision !== data.revision) {
    return failure(409, 'conflict');
  }
  if (data.command === 'return-check' || data.command === 'return') {
    if (row.review_state !== 'approved' || row.review_revision !== row.revision) {
      return failure(409, 'conflict');
    }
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
    if (row.review_state !== 'submitted' || row.review_round !== data.round) {
      return failure(409, 'conflict');
    }
    const approving = data.decision === 'approve';
    let approvalMedia: MediaEvidence | null = null;
    if (approving) {
      const current = await currentDraftStructure(client, row.id, row.revision);
      if (!(await referencesAllowed(client, row.owner_id, current))) {
        return failure(404, 'not_found');
      }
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
      [
        row.id,
        row.revision,
        row.review_round,
        state,
        reviewRevision,
        approvalMedia === null ? null : JSON.stringify(approvalMedia),
      ],
    );
    if (decided.rowCount !== 1) throw new Error('Decisão editorial não confirmada.');
    const event = approving ? 'review.approve' : 'review.reject';
    await auditSecurity(client, event, 'accepted', actor.id, row.id);
    return {
      status: 200,
      body: {
        id: row.id,
        revision: row.revision,
        reviewState: state,
        reviewRound: row.review_round,
      },
    };
  }
  const current = await currentDraftStructure(client, row.id, row.revision);
  let repaired;
  if (repairing || checkingRepair) {
    if (row.review_revision !== null && !permitsNativeAction(actor, 'review.decide')) {
      return failure(404, 'not_found');
    }
    if (repairing && row.review_round !== data.round) return failure(409, 'conflict');
    repaired = await repairBlockedReferences(client, row.owner_id, current);
    if (!repaired) return failure(409, 'conflict');
    const plan = {
      id: row.id,
      revision: row.revision,
      round: row.review_round,
      positions: repaired.positions,
      categoryPositions: repaired.categoryPositions,
    };
    if (checkingRepair) return { status: 200, body: plan };
    if (
      !isDeepStrictEqual(data.positions, plan.positions) ||
      !isDeepStrictEqual(data.categoryPositions, plan.categoryPositions)
    ) {
      return failure(409, 'conflict');
    }
  } else if (!(await referencesAllowed(client, row.owner_id, current))) {
    return failure(404, 'not_found');
  }
  if (data.command === 'publish-check' || data.command === 'publish') {
    return publishDraft(client, actor, row, current, data);
  }
  if (data.command === 'get' || data.command === 'preview') {
    if (data.command === 'preview' && data.round !== row.review_round) {
      return failure(409, 'conflict');
    }
    return { status: 200, body: project(row, current, row.revision, actor) };
  }
  if (data.command === 'history') {
    return { status: 200, body: await readHistory(client, row, actor) };
  }
  if (data.command === 'compare') return readComparison(client, row, current, data.target, actor);
  if (row.review_revision !== null && !repairing) return failure(409, 'conflict');
  if (data.command === 'media') {
    if (row.review_round !== data.round) return failure(409, 'conflict');
    const page = await readEligibleMedia(client, row.owner_id, data.after);
    if (
      page.docs.some(
        (item) => !validId(item.id) || !text(item.title, 300, true) || !text(item.alt, 500, true),
      )
    ) {
      throw new Error('Catálogo editorial incompatível.');
    }
    return {
      status: 200,
      body: { id: row.id, revision: row.revision, round: row.review_round, ...page },
    };
  }
  if (data.command === 'submit') {
    if (row.review_round !== data.round || !validId(row.review_round + 1)) {
      return failure(409, 'conflict');
    }
    if (!text(row.title, 300, true) || !text(row.summary ?? '', 600)) {
      throw new Error('Rascunho incompatível.');
    }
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
  let structure = data.command === 'update' ? (commandStructure(data) ?? current) : current;
  let title: string;
  let summary: string;
  if (repairing && repaired) {
    structure = repaired.structure;
    title = row.title;
    summary = row.summary ?? '';
    if (!text(title, 300, true) || !text(summary, 600)) {
      throw new Error('Rascunho incompatível.');
    }
  } else if (restoring) {
    const comparison = await readComparison(client, row, current, data.target);
    if (comparison.status !== 200) return comparison;
    const previous = comparison.body.previous;
    ({ title, summary } = previous);
    structure = { body: previous.body, categories: previous.categories };
  } else if (data.command === 'update') {
    ({ title, summary } = data);
  } else {
    throw new Error('Alteração editorial não confirmada.');
  }
  if (!(await referencesAllowed(client, row.owner_id, structure))) {
    return failure(400, 'invalid_reference');
  }

  const changed = await client.query(
    `UPDATE public.entries SET title = $2, summary = $3, updated_at = clock_timestamp()
    WHERE id = $1 AND _status = 'draft' RETURNING id, slug, title, kind, summary`,
    [row.id, title, summary],
  );
  const retired = await client.query(
    'UPDATE public._entries_v SET latest = false WHERE id = $1 AND latest IS TRUE',
    [row.revision],
  );
  if (changed.rowCount !== 1 || retired.rowCount !== 1) {
    throw new Error('Alteração editorial não confirmada.');
  }
  const revision = await snapshot(client, row.id);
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
  const entry = changed.rows[0];
  if (!isEntry(entry)) throw new Error('Alteração editorial não confirmada.');
  const next = { ...entry, review_round: row.review_round };
  return { status: 200, body: project(next, structure, revision) };
}
