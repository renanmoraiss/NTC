import { isDeepStrictEqual } from 'node:util';
import { validReferenceId } from './native-draft-structure-contract.mts';

export type HistoricalDocumentClient = {
  query(sql: string, values: SqlParameter[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};

type SqlRow = Record<string, unknown>;
type HistoricalDocument = SqlRow & {
  publicationDate: string | null;
  body: unknown[];
  categories: unknown[];
};
type OrderedRow = SqlRow & { _order: number };
type RowId = number | string;
type SqlParameter = number | RowId[];
type HistoricalLimits = { blockLimit: number; runLimit: number; itemLimit: number };
type ChildTable = 'blocks_paragraph_runs' | 'blocks_list_items' | 'blocks_list_items_runs';

const blockTypes = ['paragraph', 'heading', 'list', 'image'] as const;

// Defensive aggregate row budget for review, independent of editorial write limits.
const rowBudget = 4096;
const incompatible = () => new Error('Projeção histórica incompatível.');

function isRow(value: unknown): value is SqlRow {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function orderedRow(row: unknown): row is OrderedRow {
  return isRow(row) && typeof row._order === 'number' && Number.isSafeInteger(row._order);
}

function ordered<T extends OrderedRow>(rows: T[], max: number): T[] {
  if (rows.length > max || rows.some((row, index) => row._order !== index + 1))
    throw incompatible();
  return rows;
}

// The caller checks the read-only snapshot and validates the result with the historical normalizer.
export async function readHistoricalDocument(
  client: HistoricalDocumentClient,
  id: number,
  revision: number | null,
  { blockLimit, runLimit, itemLimit }: HistoricalLimits,
): Promise<HistoricalDocument | null> {
  const version = revision !== null;
  const prefix = version ? '_entries_v' : 'entries';
  const parent = revision ?? id;
  const fieldPath = (field: string) => (version ? 'version.' + field : field);
  const nestedIdentity = (row: SqlRow) => {
    const key = version ? row._uuid : row.id;
    return key == null ? {} : { id: key };
  };
  const rowId = (row: SqlRow): RowId => {
    const key = row.id;
    // Payload stores base child IDs as varchar and version child IDs as integer.
    if (version && typeof key === 'number' && Number.isSafeInteger(key)) return key;
    if (!version && typeof key === 'string' && key.length > 0) return key;
    throw incompatible();
  };
  const entry =
    revision !== null
      ? await client.query(
          `SELECT parent_id AS id, version_owner_id AS owner, version_slug AS slug,
      version_title AS title, version_kind::text AS kind, version_summary AS summary,
      version_publication_date AS "publicationDate", version_source_date AS "sourceDate",
      version_source_modified AS "sourceModified", version_cover_id AS cover,
      version__status::text AS "_status" FROM public._entries_v WHERE id = $1 AND parent_id = $2`,
          [revision, id],
        )
      : await client.query(
          `SELECT id, owner_id AS owner, slug, title, kind::text AS kind, summary,
      publication_date AS "publicationDate", source_date AS "sourceDate",
      source_modified AS "sourceModified", cover_id AS cover, _status::text AS "_status"
      FROM public.entries WHERE id = $1`,
          [id],
        );
  if (entry.rowCount === 0 && entry.rows.length === 0) return null;
  const raw = entry.rows[0];
  if (entry.rowCount !== 1 || entry.rows.length !== 1 || !isRow(raw) || raw.id !== id)
    throw incompatible();
  const date = raw.publicationDate;
  if (date !== null && (!(date instanceof Date) || !Number.isFinite(date.getTime())))
    throw incompatible();

  let remaining = rowBudget;
  async function readRows(sql: string, values: SqlParameter[]): Promise<OrderedRow[]> {
    const result = await client.query(sql + ' LIMIT $' + (values.length + 1), [
      ...values,
      remaining + 1,
    ]);
    if (
      result.rows.length > remaining ||
      result.rowCount !== result.rows.length ||
      !result.rows.every(orderedRow)
    )
      throw incompatible();
    remaining -= result.rows.length;
    return result.rows;
  }

  async function children(suffix: ChildTable, parents: RowId[]) {
    const grouped = new Map<RowId, OrderedRow[]>(parents.map((parent) => [parent, []]));
    if (!parents.length) return grouped;
    const rows = await readRows(
      `SELECT * FROM public.${prefix}_${suffix} WHERE _parent_id = ANY($1::${version ? 'integer' : 'varchar'}[])
       ORDER BY _parent_id, _order`,
      [parents],
    );
    for (const row of rows) {
      const parent = row._parent_id;
      if (typeof parent !== 'number' && typeof parent !== 'string') throw incompatible();
      const group = grouped.get(parent);
      if (!group) throw incompatible();
      group.push(row);
    }
    return grouped;
  }

  const all: (OrderedRow & { type: (typeof blockTypes)[number]; id: RowId })[] = [];
  for (const type of blockTypes) {
    const rows = await readRows(
      `SELECT * FROM public.${prefix}_blocks_${type} WHERE _parent_id = $1 ORDER BY _order`,
      [parent],
    );
    if (all.length + rows.length > blockLimit) throw incompatible();
    for (const row of rows) {
      if (row._path !== fieldPath('body')) throw incompatible();
      all.push({ ...row, type, id: rowId(row) });
    }
  }
  ordered(
    all.sort((a, b) => a._order - b._order),
    blockLimit,
  );
  const idsFor = (type: 'paragraph' | 'list') =>
    all.filter((row) => row.type === type).map((row) => row.id);
  const paragraphRuns = await children('blocks_paragraph_runs', idsFor('paragraph'));
  const listItems = await children('blocks_list_items', idsFor('list'));
  const listRuns = await children(
    'blocks_list_items_runs',
    [...listItems.values()].flat().map(rowId),
  );
  const runs = (rows: OrderedRow[]) =>
    ordered(rows, runLimit).map((row) => ({
      ...nestedIdentity(row),
      text: row.text,
      format: row.format,
      href: row.href,
    }));
  const body = all.map((row) => {
    const block = { ...nestedIdentity(row), blockType: row.type, blockName: row.block_name };
    switch (row.type) {
      case 'paragraph':
        return { ...block, runs: runs(paragraphRuns.get(row.id) ?? []) };
      case 'heading':
        return { ...block, text: row.text, level: row.level };
      case 'list':
        return {
          ...block,
          style: row.style,
          items: ordered(listItems.get(row.id) ?? [], itemLimit).map((item) => ({
            ...nestedIdentity(item),
            runs: runs(listRuns.get(rowId(item)) ?? []),
          })),
        };
      case 'image':
        return { ...block, media: row.media_id, alt: row.alt, caption: row.caption };
    }
  });
  const relations = await readRows(
    `SELECT "order" AS _order, path, categories_id FROM public.${prefix}_rels WHERE parent_id = $1 ORDER BY "order"`,
    [parent],
  );
  if (relations.some((row) => row.path !== fieldPath('categories'))) throw incompatible();
  return {
    ...raw,
    publicationDate: date === null ? null : date.toISOString(),
    body,
    categories: ordered(relations, rowBudget).map((row) => row.categories_id),
  };
}

type RevisionBlockReason =
  | 'entry-missing'
  | 'not-draft'
  | 'snapshot-missing'
  | 'multiple-versions-require-review'
  | 'snapshot-state'
  | 'snapshot-timestamp-divergence'
  | 'snapshot-content-divergence';
type HistoricalRevisionPair =
  | { classification: 'blocked'; reason: RevisionBlockReason; authorized: false }
  | { classification: 'revision-pair-matched'; revision: number; authorized: false };

// Both documents are read in the same snapshot supplied by the caller.
// The existing semantic projector validates and normalizes each document before comparison.
export async function inspectHistoricalRevisionPair(
  client: HistoricalDocumentClient,
  id: number,
  limits: HistoricalLimits,
  projectEntry: (document: HistoricalDocument) => unknown,
): Promise<HistoricalRevisionPair> {
  const blocked = (reason: RevisionBlockReason): HistoricalRevisionPair => ({
    classification: 'blocked',
    reason,
    authorized: false,
  });
  const base = await readHistoricalDocument(client, id, null, limits);
  if (!base) return blocked('entry-missing');
  const projectedBase = projectEntry(base);
  if (base._status !== 'draft') return blocked('not-draft');

  const versions = await client.query(
    `SELECT v.id, v.latest, v.version__status::text AS status,
      (e.created_at IS NOT DISTINCT FROM v.version_created_at
       AND e.updated_at IS NOT DISTINCT FROM v.version_updated_at) AS same_timestamps
     FROM public._entries_v v JOIN public.entries e ON e.id = v.parent_id
     WHERE v.parent_id = $1 ORDER BY v.id DESC LIMIT 2`,
    [id],
  );
  if (versions.rowCount !== versions.rows.length) return blocked('snapshot-state');
  if (versions.rows.length !== 1)
    return blocked(versions.rows.length ? 'multiple-versions-require-review' : 'snapshot-missing');
  const row = versions.rows[0];
  if (!isRow(row) || row.latest !== true || row.status !== 'draft' || !validReferenceId(row.id))
    return blocked('snapshot-state');
  if (row.same_timestamps !== true) return blocked('snapshot-timestamp-divergence');

  const snapshot = await readHistoricalDocument(client, id, row.id, limits);
  if (!snapshot || !isDeepStrictEqual(projectedBase, projectEntry(snapshot)))
    return blocked('snapshot-content-divergence');
  return { classification: 'revision-pair-matched', revision: row.id, authorized: false };
}
