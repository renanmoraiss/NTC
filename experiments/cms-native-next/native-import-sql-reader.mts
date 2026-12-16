// Read the historical representation, not the narrower editable DraftStructure.
type SqlId = string | number;
type SqlValue = SqlId | SqlId[];
type Row = Record<string, unknown>;
type OrderedRow = Row & { _order: number };
type BlockType = 'paragraph' | 'heading' | 'list' | 'image';
type BlockRow = OrderedRow & { type: BlockType; id: SqlId };
type ChildSuffix = 'blocks_paragraph_runs' | 'blocks_list_items' | 'blocks_list_items_runs';
export type HistoricalReadClient = {
  query(sql: string, values: SqlValue[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};
export type HistoricalReadLimits = { blockLimit: number; runLimit: number; itemLimit: number };
export type HistoricalDocument = Row & { publicationDate: string | null; body: unknown[]; categories: unknown[] };
const types: readonly BlockType[] = ['paragraph', 'heading', 'list', 'image'];
const rowBudget = 4096;
const incompatible = () => new Error('Projeção histórica incompatível.');
function asRow(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw incompatible();
  return Object.fromEntries(Object.entries(value));
}
function sqlId(value: unknown): SqlId {
  if (typeof value === 'string' || typeof value === 'number') return value;
  throw incompatible();
}
function withOrder(row: Row): OrderedRow {
  if (typeof row._order !== 'number' || !Number.isSafeInteger(row._order)) throw incompatible();
  return { ...row, _order: row._order };
}
function ordered<T extends OrderedRow>(rows: T[], max: number): T[] {
  if (rows.length > max || rows.some((row, index) => row._order !== index + 1)) throw incompatible();
  return rows;
}

// Caller supplies the consistent snapshot and applies the historical semantic normalizer.
// Limits originate from the existing content definitions; this function grants no authority.
export async function readHistoricalDocument(client: HistoricalReadClient, id: number,
  revision: number | null, { blockLimit, runLimit, itemLimit }: HistoricalReadLimits): Promise<HistoricalDocument[]> {
  if (![blockLimit, runLimit, itemLimit].every((limit) => Number.isSafeInteger(limit) && limit > 0)) throw incompatible();
  const version = revision !== null;
  const prefix = version ? '_entries_v' : 'entries';
  const parent = version ? revision : id;
  const fieldPath = (field: string) => version ? 'version.' + field : field;
  const nestedIdentity = (row: Row) => {
    const key = version ? row._uuid : row.id;
    return key == null ? {} : { id: key };
  };
  const entry = version ? await client.query(
    `SELECT parent_id AS id, version_owner_id AS owner, version_slug AS slug,
      version_title AS title, version_kind::text AS kind, version_summary AS summary,
      version_publication_date AS "publicationDate", version_source_date AS "sourceDate",
      version_source_modified AS "sourceModified", version_cover_id AS cover,
      version__status::text AS "_status" FROM public._entries_v WHERE id = $1 AND parent_id = $2`,
    [revision, id],
  ) : await client.query(
    `SELECT id, owner_id AS owner, slug, title, kind::text AS kind, summary,
      publication_date AS "publicationDate", source_date AS "sourceDate",
      source_modified AS "sourceModified", cover_id AS cover, _status::text AS "_status"
      FROM public.entries WHERE id = $1`, [id],
  );
  if (entry.rowCount === 0 && entry.rows.length === 0) return [];
  if (entry.rowCount !== 1 || entry.rows.length !== 1) throw incompatible();
  const raw = asRow(entry.rows[0]);
  if (raw.id !== id) throw incompatible();
  let remaining = rowBudget;
  async function readRows(sql: string, values: SqlValue[]): Promise<OrderedRow[]> {
    const result = await client.query(sql + ' LIMIT $' + (values.length + 1), [...values, remaining + 1]);
    if (result.rows.length > remaining || result.rowCount !== result.rows.length) throw incompatible();
    remaining -= result.rows.length;
    return result.rows.map((row) => withOrder(asRow(row)));
  }
  async function children(suffix: ChildSuffix, parents: SqlId[]): Promise<Map<SqlId, OrderedRow[]>> {
    if (!parents.length) return new Map();
    const rows = await readRows(
      `SELECT * FROM public.${prefix}_${suffix} WHERE _parent_id = ANY($1::${version ? 'integer' : 'varchar'}[])
       ORDER BY _parent_id, _order`, [parents],
    );
    const grouped = new Map<SqlId, OrderedRow[]>(parents.map((parent) => [parent, []]));
    if (grouped.size !== parents.length) throw incompatible();
    for (const row of rows) {
      const group = grouped.get(sqlId(row._parent_id));
      if (!group) throw incompatible();
      group.push(row);
    }
    return grouped;
  }
  function group(rows: Map<SqlId, OrderedRow[]>, key: SqlId): OrderedRow[] {
    const found = rows.get(key);
    if (!found) throw incompatible();
    return found;
  }
  const all: BlockRow[] = [];
  for (const type of types) {
    const rows = await readRows(
      `SELECT * FROM public.${prefix}_blocks_${type} WHERE _parent_id = $1 ORDER BY _order`, [parent],
    );
    if (rows.some((row) => row._path !== fieldPath('body'))) throw incompatible();
    all.push(...rows.map((row) => ({ ...row, id: sqlId(row.id), type })));
    if (all.length > blockLimit) throw incompatible();
  }
  ordered(all.sort((a, b) => a._order - b._order), blockLimit);
  const paragraphRuns = await children('blocks_paragraph_runs', all.filter((row) => row.type === 'paragraph').map((row) => row.id));
  const listItems = await children('blocks_list_items', all.filter((row) => row.type === 'list').map((row) => row.id));
  const listRuns = await children('blocks_list_items_runs', [...listItems.values()].flat().map((row) => sqlId(row.id)));
  const runs = (rows: OrderedRow[]) => ordered(rows, runLimit).map((row) => ({ ...nestedIdentity(row), text: row.text, format: row.format, href: row.href }));
  const body = all.map((row) => {
    const block = { ...nestedIdentity(row), blockType: row.type, blockName: row.block_name };
    switch (row.type) {
      case 'paragraph': return { ...block, runs: runs(group(paragraphRuns, row.id)) };
      case 'heading': return { ...block, text: row.text, level: row.level };
      case 'list': return { ...block, style: row.style,
        items: ordered(group(listItems, row.id), itemLimit).map((item) => ({ ...nestedIdentity(item), runs: runs(group(listRuns, sqlId(item.id))) })) };
      case 'image': return { ...block, media: row.media_id, alt: row.alt, caption: row.caption };
    }
  });
  const relations = await readRows(
    `SELECT "order" AS _order, path, categories_id FROM public.${prefix}_rels WHERE parent_id = $1 ORDER BY "order"`, [parent],
  );
  if (relations.some((row) => row.path !== fieldPath('categories'))) throw incompatible();
  if (raw.publicationDate !== null && (!(raw.publicationDate instanceof Date) || !Number.isFinite(raw.publicationDate.getTime()))) throw incompatible();
  return [{ ...raw, publicationDate: raw.publicationDate === null ? null : raw.publicationDate.toISOString(),
    body, categories: ordered(relations, rowBudget).map((row) => row.categories_id) }];
}
