import { createContentCollections } from './content-model.mjs';
import { validReferenceId } from './native-draft-structure-contract.mjs';
import { projectPersistedDocument } from './cms-migration/persisted-projection.mjs';

const definitions = createContentCollections();
const bodyDefinition = definitions.find((item) => item.slug === 'entries').fields.find((field) => field.name === 'body');
const blockLimit = bodyDefinition.maxRows;
const runLimit = bodyDefinition.blocks.find((block) => block.slug === 'paragraph').fields[0].maxRows;
const itemLimit = bodyDefinition.blocks.find((block) => block.slug === 'list').fields.find((field) => field.name === 'items').maxRows;
const types = ['paragraph', 'heading', 'list', 'image'];
// Defensive aggregate row budget for review, not an editorial write limit.
// Reject overflow explicitly rather than returning partial evidence.
const rowBudget = 4096;
const incompatible = () => new Error('Projeção histórica incompatível.');
function ordered(rows, max) {
  if (rows.length > max || rows.some((row, index) => row._order !== index + 1)) throw incompatible();
  return rows;
}

// Read the original persisted semantic representation, not the narrower editor
// contract. Preserve nullable optional fields, labels and ordered relations.
// No rights, authenticity or adoption authorization follows from this read.
export async function readImportedEntry(client, id) {
  if (!validReferenceId(id)) throw incompatible();
  const settings = await client.query(
    "SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS read_only",
  );
  if (settings.rowCount !== 1 ||
      !['repeatable read', 'serializable'].includes(settings.rows[0].isolation) ||
      settings.rows[0].read_only !== 'on') throw incompatible();

  const entry = await client.query(
    `SELECT id, owner_id AS owner, slug, title, kind::text AS kind, summary,
      publication_date AS "publicationDate", source_date AS "sourceDate",
      source_modified AS "sourceModified", cover_id AS cover, _status::text AS "_status"
      FROM public.entries WHERE id = $1`, [id],
  );
  if (entry.rowCount === 0) return [];
  if (entry.rowCount !== 1) throw incompatible();
  let remaining = rowBudget;
  async function readRows(sql, values) {
    const result = await client.query(sql + ' LIMIT $' + (values.length + 1), [...values, remaining + 1]);
    if (result.rows.length > remaining) throw incompatible();
    remaining -= result.rows.length;
    return result.rows;
  }
  async function children(suffix, parents) {
    // Only internal constant table suffixes are used.
    if (!parents.length) return new Map();
    const rows = await readRows(
      `SELECT * FROM public.entries_${suffix} WHERE _parent_id = ANY($1::varchar[])
       ORDER BY _parent_id, _order`, [parents],
    );
    const grouped = new Map(parents.map((parent) => [parent, []]));
    for (const row of rows) grouped.get(row._parent_id).push(row);
    return grouped;
  }
  const all = [];
  for (const type of types) {
    const rows = await readRows(
      `SELECT * FROM public.entries_blocks_${type} WHERE _parent_id = $1 ORDER BY _order`, [id],
    );
    if (rows.some((row) => row._path !== 'body')) throw incompatible();
    all.push(...rows.map((row) => ({ ...row, type })));
    if (all.length > blockLimit) throw incompatible();
  }
  ordered(all.sort((a, b) => a._order - b._order), blockLimit);
  const paragraphRuns = await children('blocks_paragraph_runs', all.filter((row) => row.type === 'paragraph').map((row) => row.id));
  const listItems = await children('blocks_list_items', all.filter((row) => row.type === 'list').map((row) => row.id));
  const listRuns = await children('blocks_list_items_runs', [...listItems.values()].flat().map((row) => row.id));
  const runs = (rows) => ordered(rows, runLimit).map(({ id, text, format, href }) => ({ id, text, format, href }));
  const body = all.map((row) => {
    const block = { id: row.id, blockType: row.type, blockName: row.block_name };
    switch (row.type) {
      case 'paragraph': return { ...block, runs: runs(paragraphRuns.get(row.id)) };
      case 'heading': return { ...block, text: row.text, level: row.level };
      case 'list': return { ...block, style: row.style,
        items: ordered(listItems.get(row.id), itemLimit).map((item) => ({ id: item.id, runs: runs(listRuns.get(item.id)) })) };
      case 'image': return { ...block, media: row.media_id, alt: row.alt, caption: row.caption };
      default: throw incompatible();
    }
  });
  const relations = await readRows(
    'SELECT "order" AS _order, path, categories_id FROM public.entries_rels WHERE parent_id = $1 ORDER BY "order"', [id],
  );
  if (relations.some((row) => row.path !== 'categories')) throw incompatible();
  const raw = entry.rows[0];
  const doc = {
    ...raw,
    publicationDate: raw.publicationDate === null ? null : raw.publicationDate.toISOString(),
    body, categories: ordered(relations, rowBudget).map((row) => row.categories_id),
  };
  // Validate every declared field and nested identity using the historical
  // normalizer. Return the raw semantic shape for the existing verifier.
  projectPersistedDocument('entries', doc, definitions);
  return [doc];
}
