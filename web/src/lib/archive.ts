import {
  isRemovedPublicationSlug,
  localContentPages,
  type LocalContentPage,
} from '@/data/local-content';
import assetLookup from '@/data/asset-lookup.json';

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
  return archivePosts().filter(
    (post) => !eventOnlyArchiveSlugs.has(post.slug),
  );
}

/** Remapeia links capturados para recursos da nova aplicação; não direciona ao WordPress. */
export function mapOriginalHref(href: string | undefined): string | undefined {
  if (!href || href.startsWith('#')) return href;
  if (href.startsWith('/') && !href.startsWith('//')) {
    const slug = href.split('/').filter(Boolean)[0];
    return slug && isRemovedPublicationSlug(slug) ? undefined : href;
  }
  try {
    const url = new URL(href);
    if (!['www.ntc.eng.br', 'ntc.eng.br'].includes(url.hostname)) return href;
    if (url.pathname.startsWith('/wp-content/uploads/')) {
      return (
        (assetLookup as Record<string, string>)[url.origin + url.pathname] ??
        (assetLookup as Record<string, string>)[`https://www.ntc.eng.br${url.pathname}`]
      );
    }
    if (url.pathname === '/') return '/';
    const slug = url.pathname.split('/').filter(Boolean)[0];
    if (slug && isRemovedPublicationSlug(slug)) return undefined;
    const path = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
    const single = path.split('/').filter(Boolean);
    if (single.length === 1 && localContentPages.some((page) => page.slug === single[0]))
      return path + url.hash;
    if (single[0] === 'contato' || single[0] === '880-2') return path + url.hash;
    if (single[0] === 'author' || single[0] === 'category' || single[0]?.startsWith('dt_'))
      return path + url.hash;
    if (/^\/\d{4}\/\d{2}\/\d{2}\/$/.test(path)) return path + url.hash;
    if (/^\/(?:cursos|eventos|ultimas-noticias)\/page\/\d+\/$/.test(path)) return path + url.hash;
    // Links de origem não resolvidos não devem levar o visitante ao site descontinuado.
    return undefined;
  } catch {
    return undefined;
  }
}
