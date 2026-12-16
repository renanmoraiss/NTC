export { readDraftStructure } from './native-draft-structure-reader.mts';
export { writeDraftStructure, currentDraftStructure } from './native-draft-structure-writer.mts';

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
