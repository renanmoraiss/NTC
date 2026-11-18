import {
  isRemovedPublicationSlug,
  localContentPages,
  type LocalContentPage,
} from '@/data/local-content';

export const archiveCategories = {
  compositos: 'Compósitos',
  eventos: 'Eventos',
  cursos: 'Cursos',
  'ultimas-noticias': 'Últimas Notícias',
} as const;

export function archivePosts(category?: string): LocalContentPage[] {
  const posts = localContentPages.filter((page) => page.kind === 'post');
  const selected = category ? posts.filter((post) => post.categorySlugs.includes(category)) : posts;
  return [...selected].sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

/**
 * A listagem histórica de Últimas Notícias contém 15 publicações (10 + 5).
 * Estes três registros eram exclusivos dos arquivos de eventos e não figuram
 * na paginação da página original de notícias.
 */
const eventOnlyArchiveSlugs = new Set([
  'sampe-brasil-2016',
  'alunos-participam-do-22-cbecimat',
  'mototudent-2016',
]);

export const NEWS_ARCHIVE_PAGE_SIZE = 10;

export function newsArchivePosts(): LocalContentPage[] {
  return archivePosts().filter((post) => !eventOnlyArchiveSlugs.has(post.slug));
}
