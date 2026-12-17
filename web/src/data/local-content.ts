import siteCatalog from './site-content.json';
import { isContentCatalog, type LocalContentPage } from './content-contract.ts';

export type { ContentAttributes, ContentNode, LocalContentPage } from './content-contract.ts';

// Os seis anúncios vazios foram descontinuados e redirecionados para Cursos.
export const removedPublicationSlugs = new Set([
  '1267',
  'em-breve',
  'em-breve-2',
  'em-breve-3',
  'em-breve-4',
  'em-breve-5',
]);

export function isRemovedPublicationSlug(slug: string): boolean {
  return removedPublicationSlugs.has(slug);
}

// Catálogo editorial interno: nenhuma consulta a serviços externos é necessária.
const catalog: unknown = siteCatalog;
if (!isContentCatalog(catalog)) throw new Error('Invalid local editorial catalog');
export const localContentPages: LocalContentPage[] = catalog.pages.filter(
  (page) => !isRemovedPublicationSlug(page.slug),
);
export function getLocalContentPage(slug: string): LocalContentPage | undefined {
  return localContentPages.find((page) => page.slug === slug);
}
