import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { validDraftStructure, validReferenceId } from './native-draft-structure-contract.mts';
import type { DraftBlock, DraftRun, DraftStructure } from './native-draft-structure-contract.mts';
import { readDraftStructure } from './native-draft-structure-reader.mts';

type SqlId = string | number;
type Fields = Record<string, SqlId>;
type BlockSuffix = `blocks_${DraftBlock['blockType']}`;
type ChildSuffix = BlockSuffix | 'blocks_paragraph_runs' | 'blocks_list_items' | 'blocks_list_items_runs';
type Table = `entries_${ChildSuffix | 'rels'}` | `_entries_v_${ChildSuffix | 'rels'}`;
type Parents = [string | number, number];
export type DraftStructureWriteClient = {
  query(sql: string, values: SqlId[]): Promise<{ rowCount: number | null; rows: unknown[] }>;
};

const types: readonly DraftBlock['blockType'][] = ['paragraph', 'heading', 'list', 'image'];
const fieldPath = (version: boolean, field: string) => version ? 'version.' + field : field;
const incompatible = () => new Error('Estrutura editorial incompatível.');

// Table and column names originate only from internal constants and projections.
async function insert(client: DraftStructureWriteClient, table: Table, fields: Fields): Promise<SqlId> {
  const columns = Object.keys(fields);
  const result = await client.query(
    `INSERT INTO public.${table} (${columns.map((name) => '"' + name + '"').join(', ')})
    VALUES (${columns.map((_, i) => '$' + (i + 1)).join(', ')}) RETURNING id`,
    Object.values(fields),
  );
  const row = result.rows[0];
  if (result.rowCount !== 1 || result.rows.length !== 1 || !row || typeof row !== 'object' || !('id' in row))
    throw incompatible();
  if (typeof row.id === 'string' && row.id.length > 0) return row.id;
  if (validReferenceId(row.id)) return row.id;
  throw incompatible();
}

async function pair(client: DraftStructureWriteClient, suffix: ChildSuffix,
  parents: Parents, order: number, fields: Fields): Promise<Parents> {
  const uuid = randomBytes(12).toString('hex');
  const common = { _order: order, ...fields };
  const versionFields = Object.hasOwn(fields, '_path')
    ? { ...common, _path: fieldPath(true, String(fields._path)) }
    : common;
  const base = await insert(client, `entries_${suffix}`, { ...common, id: uuid, _parent_id: parents[0] });
  if (base !== uuid) throw incompatible();
  const version = await insert(client, `_entries_v_${suffix}`, { ...versionFields, _uuid: uuid, _parent_id: parents[1] });
  if (!validReferenceId(version)) throw incompatible();
  return [base, version];
}

async function writeRuns(client: DraftStructureWriteClient, suffix: 'blocks_paragraph_runs' | 'blocks_list_items_runs',
  parents: Parents, runs: DraftRun[]) {
  for (const [index, run] of runs.entries()) await pair(client, suffix, parents, index + 1, run);
}

// The caller owns authorization, locks and transaction rollback. No new transaction here.
export async function writeDraftStructure(client: DraftStructureWriteClient, id: unknown,
  revision: unknown, structure: unknown): Promise<void> {
  if (!validReferenceId(id) || !validReferenceId(revision) || !validDraftStructure(structure)) throw incompatible();
  // FKs remove only base children; historical versions are preserved.
  for (const type of types) {
    const query = 'DELETE FROM public.entries_blocks_' + type + ' WHERE _parent_id = $1';
    await client.query(query, [id]);
  }
  await client.query('DELETE FROM public.entries_rels WHERE parent_id = $1', [id]);
  for (const [index, block] of structure.body.entries()) {
    const fields: Fields = { _path: 'body' };
    if (block.blockType === 'heading') {
      Object.assign(fields, { text: block.text, level: block.level });
    } else if (block.blockType === 'list') {
      fields.style = block.style;
    } else if (block.blockType === 'image') {
      Object.assign(fields, { media_id: block.media, alt: block.alt, caption: block.caption });
    }
    const parents = await pair(client, `blocks_${block.blockType}`, [id, revision], index + 1, fields);
    if (block.blockType === 'paragraph') {
      await writeRuns(client, 'blocks_paragraph_runs', parents, block.runs);
    } else if (block.blockType === 'list') {
      for (const [itemIndex, item] of block.items.entries()) {
        const itemParents = await pair(client, 'blocks_list_items', parents, itemIndex + 1, {});
        await writeRuns(client, 'blocks_list_items_runs', itemParents, item.runs);
      }
    }
  }
  for (const [index, category] of structure.categories.entries()) {
    await insert(client, 'entries_rels', { order: index + 1, parent_id: id, path: 'categories', categories_id: category });
    await insert(client, '_entries_v_rels', { order: index + 1, parent_id: revision, path: 'version.categories', categories_id: category });
  }
  const base = await readDraftStructure(client, id);
  const version = await readDraftStructure(client, revision, true);
  if (!isDeepStrictEqual(base, structure) || !isDeepStrictEqual(version, structure)) throw incompatible();
}

export async function currentDraftStructure(client: DraftStructureWriteClient, id: number,
  revision: number): Promise<DraftStructure> {
  const base = await readDraftStructure(client, id);
  const version = await readDraftStructure(client, revision, true);
  if (!isDeepStrictEqual(base, version)) throw incompatible();
  return base;
}
