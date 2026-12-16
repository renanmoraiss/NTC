export const contentLabels = {
  entries: 'Páginas e notícias',
  categories: 'Categorias',
  laboratories: 'Laboratórios',
  equipment: 'Equipamentos',
  publications: 'Publicações',
  projects: 'Projetos',
  services: 'Serviços e técnicas',
  people: 'Equipe e pesquisadores',
  partners: 'Parceiros',
  media: 'Mídias',
} as const;
export const navigationLabels = { ...contentLabels, users: 'Usuários' } as const;
export type ContentCollection = keyof typeof contentLabels;
export type NavigationCollection = keyof typeof navigationLabels;
export type NavigationItem = { slug: NavigationCollection; group: string; columns: string[] };
export type NavigationResult = { operationsEnabled: false; collections: NavigationItem[] };
export type ContentDocument = { id: number; title: string | null; status: 'draft' | 'published' | null };
export type ContentResult = { collection: ContentCollection; docs: ContentDocument[]; next: number | null };
export type ReadStatus = 'initializing' | 'idle' | 'loading' | 'denied' | 'ready';

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isContentCollection = (value: unknown): value is ContentCollection => typeof value === 'string' && Object.hasOwn(contentLabels, value);
const isNavigationCollection = (value: unknown): value is NavigationCollection => typeof value === 'string' && Object.hasOwn(navigationLabels, value);

// Validação de resposta, não autorização. A autoridade permanece no servidor.
export function validNavigation(data: unknown): data is NavigationResult {
  if (!record(data) || data.operationsEnabled !== false || !Array.isArray(data.collections)) return false;
  const items: unknown[] = data.collections;
  if (items.length < 1 || items.length > Object.keys(navigationLabels).length) return false;
  const seen = new Set<NavigationCollection>();
  for (const item of items) {
    if (!record(item) || !isNavigationCollection(item.slug) || seen.has(item.slug) ||
        typeof item.group !== 'string' || item.group.length === 0 || item.group.length > 80 ||
        !Array.isArray(item.columns) || item.columns.length === 0 || item.columns.length > 16 ||
        !item.columns.every((column: unknown) => typeof column === 'string' && column.length <= 80)) return false;
    seen.add(item.slug);
  }
  return true;
}

export function validResult(data: unknown, collection: string, after: number): data is ContentResult {
  if (!isContentCollection(collection) || !Number.isSafeInteger(after) || after < 0 ||
      !record(data) || data.collection !== collection || !Array.isArray(data.docs) || data.docs.length > 20) return false;
  const docs: unknown[] = data.docs;
  let previous = after;
  for (const doc of docs) {
    if (!record(doc) || typeof doc.id !== 'number' || !Number.isSafeInteger(doc.id) || doc.id <= previous ||
        (doc.title !== null && (typeof doc.title !== 'string' || doc.title.length > 300)) ||
        (doc.status !== null && doc.status !== 'draft' && doc.status !== 'published')) return false;
    previous = doc.id;
  }
  return data.next === null || (docs.length === 20 && data.next === previous);
}
