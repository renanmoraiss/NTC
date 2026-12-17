import { permitsNativeAction } from '../cms-identity/native-access-policy.mts';
import type { NativeIdentityId, NativeMfaActor } from '../cms-identity/native-access-policy.mts';

// Identificadores SQL fixos: nunca interpolar uma tabela ou campo fornecido pelo cliente.
const tables = {
  entries: 'public.entries',
  categories: 'public.categories',
  laboratories: 'public.laboratories',
  equipment: 'public.equipment',
  publications: 'public.publications',
  projects: 'public.projects',
  services: 'public.services',
  people: 'public.people',
  partners: 'public.partners',
  media: 'public.media',
} as const;
const pageSize = 20;

type ContentCollection = keyof typeof tables;
type ContentReadRequest = { collection: ContentCollection; after: number };
type ContentSummary = { id: number; title: string | null; status: 'draft' | 'published' | null };
type ContentPage = { collection: ContentCollection; docs: ContentSummary[]; next: number | null };
type ContentReadClient = {
  query(
    sql: string,
    values: [reviewer: boolean, owner: NativeIdentityId, after: number, limit: number],
  ): Promise<{ rows: unknown[] }>;
};

const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isContentCollection = (value: unknown): value is ContentCollection =>
  typeof value === 'string' && Object.hasOwn(tables, value);
const incompatible = () => new Error('Projeção de conteúdo incompatível.');

export function validContentRead(data: unknown): data is ContentReadRequest {
  return (
    isRow(data) &&
    Object.keys(data).sort().join(',') === 'after,collection' &&
    isContentCollection(data.collection) &&
    typeof data.after === 'number' &&
    Number.isSafeInteger(data.after) &&
    data.after >= 0 &&
    data.after <= 2147483647
  );
}

// Executar apenas dentro do callback transacional da autoridade MFA.
// As linhas permanecem protegidas contra alterações até o commit da autorização.
export async function readNativeContent(
  client: ContentReadClient,
  actor: NativeMfaActor,
  data: unknown,
): Promise<ContentPage | false> {
  if (!validContentRead(data) || !permitsNativeAction(actor, 'admin.access')) return false;
  const reviewer = actor.role === 'administrator' || actor.role === 'editor';
  const table = tables[data.collection];
  const query = `SELECT id, owner_id, title, _status FROM ${table}
    WHERE owner_id IS NOT NULL AND ($1::boolean OR owner_id = $2) AND id > $3
    ORDER BY id LIMIT $4 FOR SHARE`;
  const { rows } = await client.query(query, [reviewer, actor.id, data.after, pageSize + 1]);
  if (rows.length > pageSize + 1) throw incompatible();
  const docs = rows.slice(0, pageSize).map((row): ContentSummary => {
    if (!isRow(row)) throw incompatible();
    const { id, owner_id, title, _status: status } = row;
    if (
      !permitsNativeAction(actor, 'draft.read', { ownerId: owner_id }) ||
      typeof id !== 'number' ||
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      (title !== null && (typeof title !== 'string' || title.length > 300)) ||
      (status !== null && status !== 'draft' && status !== 'published')
    )
      throw incompatible();
    return { id, title, status };
  });
  return {
    collection: data.collection,
    docs,
    next: rows.length > pageSize ? (docs.at(-1)?.id ?? null) : null,
  };
}
