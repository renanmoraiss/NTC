import { DRAFT_MAX_BLOCKS, DRAFT_MAX_CATEGORIES, validDraftStructure } from './native-draft-structure-contract.mts';
import type { DraftBlock, DraftStructure } from './native-draft-structure-contract.mts';

type SqlId = string | number;
type SqlRow = Record<string, unknown>;
type BlockType = DraftBlock['blockType'];
type TableSuffix = `blocks_${BlockType}` | 'blocks_paragraph_runs' | 'blocks_list_items' | 'blocks_list_items_runs';
export type DraftStructureReadClient = {
  query(sql: string, values: SqlId[]): Promise<{ rows: unknown[] }>;
};

const types: readonly BlockType[] = ['paragraph', 'heading', 'list', 'image'];
const prefix = (version: boolean) => version ? '_entries_v' : 'entries';
const fieldPath = (version: boolean, field: string) => version ? 'version.' + field : field;
const incompatible = () => new Error('Estrutura editorial incompatível.');

const isRow = (value: unknown): value is SqlRow =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function asRow(value: unknown): SqlRow {
  if (!isRow(value)) throw incompatible();
  return value;
}

function rowId(value: unknown): SqlId {
  if (typeof value !== 'string' && typeof value !== 'number') throw incompatible();
  return value;
}

// Only internal constant suffixes are used to form SQL identifiers.
async function rows(client: DraftStructureReadClient, version: boolean, suffix: TableSuffix,
  parent: SqlId, limit = DRAFT_MAX_BLOCKS + 1): Promise<SqlRow[]> {
  const result = await client.query(
    `SELECT * FROM public.${prefix(version)}_${suffix}
    WHERE _parent_id = $1 ORDER BY _order LIMIT $2`,
    [parent, limit],
  );
  return result.rows.map(asRow);
}

function ordered<T extends SqlRow>(items: T[], max: number): T[] {
  if (items.length > max || items.some((item, index) => item._order !== index + 1)) throw incompatible();
  return items;
}

async function readRuns(client: DraftStructureReadClient, version: boolean,
  suffix: 'blocks_paragraph_runs' | 'blocks_list_items_runs', parent: SqlId) {
  const result = await rows(client, version, suffix, parent, 9);
  return ordered(result, 8).map(({ text, format, href }) => ({ text, format, href: href ?? '' }));
}

// Project untrusted SQL values, then narrow through the existing complete editorial contract.
export async function readDraftStructure(client: DraftStructureReadClient, parent: number,
  version = false): Promise<DraftStructure> {
  const blocks: { _order: number; block: unknown }[] = [];
  for (const type of types) {
    const result = await rows(client, version, `blocks_${type}`, parent);
    if (blocks.length + result.length > DRAFT_MAX_BLOCKS) throw incompatible();
    for (const row of result) {
      if (row._path !== fieldPath(version, 'body') || row.block_name !== null ||
          typeof row._order !== 'number' || !Number.isSafeInteger(row._order)) throw incompatible();
      let block: unknown;
      switch (type) {
        case 'paragraph':
          block = { blockType: type, runs: await readRuns(client, version, 'blocks_paragraph_runs', rowId(row.id)) };
          break;
        case 'heading':
          block = { blockType: type, text: row.text, level: row.level };
          break;
        case 'list': {
          const items = await rows(client, version, 'blocks_list_items', rowId(row.id), 9);
          const projected = [];
          for (const item of ordered(items, 8)) {
            projected.push({ runs: await readRuns(client, version, 'blocks_list_items_runs', rowId(item.id)) });
          }
          block = { blockType: type, style: row.style, items: projected };
          break;
        }
        case 'image':
          block = { blockType: type, media: row.media_id, alt: row.alt, caption: row.caption ?? '' };
          break;
      }
      blocks.push({ _order: row._order, block });
    }
  }
  blocks.sort((a, b) => a._order - b._order);
  const relations = await client.query(
    `SELECT "order" AS _order, path, categories_id FROM public.${prefix(version)}_rels
    WHERE parent_id = $1 ORDER BY "order" LIMIT $2`,
    [parent, DRAFT_MAX_CATEGORIES + 1],
  );
  const relationRows = relations.rows.map(asRow);
  if (relationRows.some((row) => row.path !== fieldPath(version, 'categories'))) throw incompatible();
  const structure = {
    body: ordered(blocks, DRAFT_MAX_BLOCKS).map(({ block }) => block),
    categories: ordered(relationRows, DRAFT_MAX_CATEGORIES).map(({ categories_id }) => categories_id),
  };
  if (!validDraftStructure(structure)) throw incompatible();
  return structure;
}
