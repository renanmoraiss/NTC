import { permitsNativeAction } from './native-identity-boundary.mts';
import type { NativeMfaActor } from './native-access-policy.mts';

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
export type ContentReadInput = { collection: string; after: number };
export type ContentReadClient = {
  query(sql: string, values: (boolean | string | number)[]): Promise<{ rows: unknown[] }>;
};
export type ContentReadDocument = { id: number; title: string | null; status: 'draft' | 'published' | null };
export type ContentReadResult = { collection: string; docs: ContentReadDocument[]; next: number | null };

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validContentRead(data: unknown): data is ContentReadInput {
  return (
    record(data) &&
    Object.keys(data).sort().join(',') === 'after,collection' &&
    typeof data.collection === 'string' &&
    tables.has(data.collection) &&
    typeof data.after === 'number' &&
    Number.isSafeInteger(data.after) &&
    data.after >= 0 &&
    data.after <= 2147483647
  );
}

// Executar apenas dentro do callback transacional da autoridade MFA.
// As linhas permanecem protegidas contra alterações até o commit da autorização.
export async function readNativeContent(client: ContentReadClient, actor: NativeMfaActor, data: unknown): Promise<ContentReadResult | false> {
  if (!validContentRead(data) || !permitsNativeAction(actor, 'admin.access')) return false;
  const reviewer = actor.role === 'administrator' || actor.role === 'editor';
  const table = tables.get(data.collection);
  if (!table) return false;
  const query = `SELECT id, owner_id, title, _status FROM ${table}
    WHERE owner_id IS NOT NULL AND ($1::boolean OR owner_id = $2) AND id > $3
    ORDER BY id LIMIT $4 FOR SHARE`;
  const { rows } = await client.query(query, [reviewer, actor.id, data.after, pageSize + 1]);
  const docs = rows.slice(0, pageSize).map((row): ContentReadDocument => {
    if (
      !record(row) ||
      !permitsNativeAction(actor, 'draft.read', { ownerId: row.owner_id }) ||
      typeof row.id !== 'number' ||
      !Number.isSafeInteger(row.id) ||
      row.id <= 0 ||
      (row.title !== null && (typeof row.title !== 'string' || row.title.length > 300)) ||
      (row._status !== null && row._status !== 'draft' && row._status !== 'published')
    ) {
      throw new Error('Projeção de conteúdo incompatível.');
    }
    return { id: row.id, title: row.title, status: row._status };
  });
  return {
    collection: data.collection,
    docs,
    next: rows.length > pageSize ? docs.at(-1)?.id ?? null : null,
  };
}
