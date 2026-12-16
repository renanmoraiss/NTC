import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { DRAFT_MAX_BLOCKS, DRAFT_MAX_CATEGORIES, validDraftStructure } from './native-draft-structure-contract.mts';

const types = ['paragraph', 'heading', 'list', 'image'];
const prefix = (version) => (version ? '_entries_v' : 'entries');
const fieldPath = (version, field) => (version ? 'version.' + field : field);
const incompatible = () => new Error('Estrutura editorial incompatível.');

// Apenas sufixos constantes internos; nunca receber nomes SQL do transporte.
async function rows(client, version, suffix, parent, limit = DRAFT_MAX_BLOCKS + 1) {
  const result = await client.query(
    `SELECT * FROM public.${prefix(version)}_${suffix}
    WHERE _parent_id = $1 ORDER BY _order LIMIT $2`,
    [parent, limit],
  );
  return result.rows;
}

function ordered(items, max) {
  if (items.length > max || items.some((item, index) => item._order !== index + 1)) {
    throw incompatible();
  }
  return items;
}

async function readRuns(client, version, suffix, parent) {
  const result = await rows(client, version, suffix, parent, 9);
  return ordered(result, 8).map(({ text, format, href }) => ({
    text,
    format,
    href: href ?? '',
  }));
}

export async function readDraftStructure(client, parent, version = false) {
  const blocks = [];
  for (const type of types) {
    const result = await rows(client, version, 'blocks_' + type, parent);
    if (blocks.length + result.length > DRAFT_MAX_BLOCKS) throw incompatible();
    for (const row of result) {
      if (row._path !== fieldPath(version, 'body') || row.block_name !== null) {
        throw incompatible();
      }
      let block;
      switch (type) {
        case 'paragraph':
          block = {
            blockType: type,
            runs: await readRuns(client, version, 'blocks_paragraph_runs', row.id),
          };
          break;
        case 'heading':
          block = { blockType: type, text: row.text, level: row.level };
          break;
        case 'list': {
          const items = await rows(client, version, 'blocks_list_items', row.id, 9);
          const projected = [];
          for (const item of ordered(items, 8)) {
            projected.push({
              runs: await readRuns(client, version, 'blocks_list_items_runs', item.id),
            });
          }
          block = { blockType: type, style: row.style, items: projected };
          break;
        }
        case 'image':
          block = {
            blockType: type,
            media: row.media_id,
            alt: row.alt,
            caption: row.caption ?? '',
          };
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
  if (relations.rows.some((row) => row.path !== fieldPath(version, 'categories'))) {
    throw incompatible();
  }
  const structure = {
    body: ordered(blocks, DRAFT_MAX_BLOCKS).map(({ block }) => block),
    categories: ordered(relations.rows, DRAFT_MAX_CATEGORIES).map(({ categories_id }) => categories_id),
  };
  if (!validDraftStructure(structure)) throw incompatible();
  return structure;
}

const eligibleImage = `owner_id = $2 AND _status = 'published' AND rights = 'authorized'
  AND mime_type IN ('image/jpeg', 'image/png', 'image/webp')
  AND filename IS NOT NULL AND filesize > 0
  AND NOT EXISTS (
    SELECT 1 FROM ntc_security.media_blobs b WHERE b.media_id = media.id
      AND COALESCE((
        SELECT d.decision FROM ntc_security.media_rights_decisions d
        WHERE d.media_id = b.media_id AND d.owner_id = b.owner_id AND d.digest = b.digest
        ORDER BY d.round DESC LIMIT 1
      ), 'authorize') <> 'authorize'
  )`;

export async function readEligibleMedia(client, owner, after) {
  const result = await client.query(
    `SELECT id, title, alt FROM public.media WHERE id > $1 AND ${eligibleImage}
    ORDER BY id LIMIT 21 FOR SHARE`,
    [after, owner],
  );
  const docs = result.rows.slice(0, 20);
  return { docs, next: result.rows.length > 20 ? docs[19].id : null };
}

export async function referencesAllowed(client, owner, structure) {
  // Mesmo responsável editorial para autor e revisor: nenhum ID alheio é adotado.
  const categories = structure.categories;
  const images = structure.body.filter((block) => block.blockType === 'image');
  const media = [...new Set(images.map((block) => block.media))];
  if (categories.length) {
    const result = await client.query(
      `SELECT id FROM public.categories WHERE id = ANY($1::integer[])
      AND owner_id = $2 AND _status = 'published' ORDER BY id FOR SHARE`,
      [categories, owner],
    );
    if (result.rowCount !== categories.length) return false;
  }
  if (media.length) {
    const result = await client.query(
      `SELECT id FROM public.media WHERE id = ANY($1::integer[])
      AND ${eligibleImage} ORDER BY id FOR SHARE`,
      [media, owner],
    );
    if (result.rowCount !== media.length) return false;
  }
  return true;
}

// Aprovação e publicação exigem binário gerenciado.
export async function publicationMedia(client, owner, structure) {
  const images = structure.body.filter((block) => block.blockType === 'image');
  const ids = [...new Set(images.map((block) => block.media))];
  if (!ids.length) return [];
  const result = await client.query(
    `SELECT m.id, encode(b.digest, 'hex') AS sha256
    FROM public.media m JOIN ntc_security.media_blobs b
      ON b.media_id = m.id AND b.owner_id = m.owner_id
    WHERE m.id = ANY($1::integer[]) AND m.owner_id = $2 AND m.rights = 'authorized'
      AND m._status = 'published' AND m.mime_type = 'image/png'
      AND m.filename IS NOT NULL AND m.filesize = octet_length(b.bytes)
      AND COALESCE((
        SELECT d.decision FROM ntc_security.media_rights_decisions d
        WHERE d.media_id = b.media_id AND d.owner_id = b.owner_id AND d.digest = b.digest
        ORDER BY d.round DESC LIMIT 1
      ), 'authorize') = 'authorize'
    ORDER BY m.id FOR SHARE OF m`,
    [ids, owner],
  );
  return result.rowCount === ids.length ? result.rows : null;
}

// Diagnosticar somente referências tecnicamente indisponíveis, sem revelar IDs alheios.
export async function repairBlockedReferences(client, owner, current) {
  const categories = [];
  const categoryPositions = [];
  for (const [index, category] of current.categories.entries()) {
    const allowed = await referencesAllowed(client, owner, { body: [], categories: [category] });
    if (allowed) categories.push(category);
    else categoryPositions.push(index + 1);
  }
  const body = [];
  const positions = [];
  for (const [index, block] of current.body.entries()) {
    const eligible =
      block.blockType !== 'image' ||
      ((await referencesAllowed(client, owner, { body: [block], categories: [] })) &&
        (await publicationMedia(client, owner, { body: [block], categories: [] })) !== null);
    if (eligible) body.push(block);
    else positions.push(index + 1);
  }
  const repaired = { body, categories };
  if (!positions.length && !categoryPositions.length) return null;
  if (!(await referencesAllowed(client, owner, repaired))) return null;
  if ((await publicationMedia(client, owner, repaired)) === null) return null;
  return { positions, categoryPositions, structure: repaired };
}

async function insert(client, table, fields) {
  const columns = Object.keys(fields);
  const result = await client.query(
    `INSERT INTO public.${table} (${columns.map((name) => '"' + name + '"').join(', ')})
    VALUES (${columns.map((_, i) => '$' + (i + 1)).join(', ')}) RETURNING id`,
    Object.values(fields),
  );
  if (result.rowCount !== 1) throw incompatible();
  return result.rows[0].id;
}

async function pair(client, suffix, parents, order, fields) {
  const uuid = randomBytes(12).toString('hex');
  const common = { _order: order, ...fields };
  const versionFields = Object.hasOwn(fields, '_path')
    ? { ...common, _path: fieldPath(true, fields._path) }
    : common;
  return [
    await insert(client, 'entries_' + suffix, {
      ...common,
      id: uuid,
      _parent_id: parents[0],
    }),
    await insert(client, '_entries_v_' + suffix, {
      ...versionFields,
      _uuid: uuid,
      _parent_id: parents[1],
    }),
  ];
}

async function writeRuns(client, suffix, parents, runs) {
  for (const [index, run] of runs.entries()) {
    await pair(client, suffix, parents, index + 1, run);
  }
}

export async function writeDraftStructure(client, id, revision, structure) {
  if (!validDraftStructure(structure)) throw incompatible();
  // As FKs do modelo removem somente os filhos da linha base; versões antigas ficam intactas.
  for (const type of types) {
    const query = 'DELETE FROM public.entries_blocks_' + type + ' WHERE _parent_id = $1';
    await client.query(query, [id]);
  }
  await client.query('DELETE FROM public.entries_rels WHERE parent_id = $1', [id]);
  for (const [index, block] of structure.body.entries()) {
    const fields = { _path: 'body' };
    if (block.blockType === 'heading') {
      Object.assign(fields, { text: block.text, level: block.level });
    } else if (block.blockType === 'list') {
      fields.style = block.style;
    } else if (block.blockType === 'image') {
      Object.assign(fields, { media_id: block.media, alt: block.alt, caption: block.caption });
    }
    const parents = await pair(
      client,
      'blocks_' + block.blockType,
      [id, revision],
      index + 1,
      fields,
    );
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
    for (const [table, parent_id, version] of [
      ['entries_rels', id, false],
      ['_entries_v_rels', revision, true],
    ]) {
      await insert(client, table, {
        order: index + 1,
        parent_id,
        path: fieldPath(version, 'categories'),
        categories_id: category,
      });
    }
  }
  const base = await readDraftStructure(client, id);
  const version = await readDraftStructure(client, revision, true);
  if (!isDeepStrictEqual(base, structure) || !isDeepStrictEqual(version, structure)) {
    throw incompatible();
  }
}

export async function currentDraftStructure(client, id, revision) {
  const base = await readDraftStructure(client, id);
  const version = await readDraftStructure(client, revision, true);
  if (!isDeepStrictEqual(base, version)) throw incompatible();
  return base;
}
