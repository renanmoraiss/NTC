import { permitsNativeAction } from './native-identity-boundary.mjs';

// Identificadores SQL fixos: nunca interpolar uma tabela ou campo fornecido pelo cliente.
const tables = new Map([
  ['entries', 'public.entries'],
  ['categories', 'public.categories'],
  ['laboratories', 'public.laboratories'],
  ['equipment', 'public.equipment'],
  ['publications', 'public.publications'],
  ['projects', 'public.projects'],
  ['services', 'public.services'],
  ['people', 'public.people'],
  ['partners', 'public.partners'],
  ['media', 'public.media'],
]);
const pageSize = 20;

export function validContentRead(data) {
  return (
    !!data &&
    Object.keys(data).sort().join(',') === 'after,collection' &&
    tables.has(data.collection) &&
    Number.isSafeInteger(data.after) &&
    data.after >= 0 &&
    data.after <= 2147483647
  );
}

// Executar apenas dentro do callback transacional da autoridade MFA.
// As linhas permanecem protegidas contra alterações até o commit da autorização.
export async function readNativeContent(client, actor, data) {
  if (!validContentRead(data) || !permitsNativeAction(actor, 'admin.access')) return false;
  const reviewer = actor.role === 'administrator' || actor.role === 'editor';
  const table = tables.get(data.collection);
  const query = `SELECT id, owner_id, title, _status FROM ${table}
    WHERE owner_id IS NOT NULL AND ($1::boolean OR owner_id = $2) AND id > $3
    ORDER BY id LIMIT $4 FOR SHARE`;
  const { rows } = await client.query(query, [reviewer, actor.id, data.after, pageSize + 1]);
  const docs = rows.slice(0, pageSize).map((row) => {
    if (
      !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id }) ||
      !Number.isSafeInteger(row.id) ||
      row.id <= 0 ||
      (row.title !== null && (typeof row.title !== 'string' || row.title.length > 300)) ||
      ![null, 'draft', 'published'].includes(row._status)
    ) {
      throw new Error('Projeção de conteúdo incompatível.');
    }
    return { id: row.id, title: row.title, status: row._status };
  });
  return {
    collection: data.collection,
    docs,
    next: rows.length > pageSize ? docs.at(-1).id : null,
  };
}
