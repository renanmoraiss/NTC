import siteCatalog from './site-content.json';

export type ContentAttributes = {
  href?: string;
  src?: string;
  alt?: string;
  title?: string;
  id?: string;
  width?: number;
  height?: number;
  colSpan?: number;
  rowSpan?: number;
  scope?: string;
  dateTime?: string;
  'data-layout'?:
    | 'row'
    | 'column'
    | 'logos'
    | 'publication'
    | 'gallery'
    | 'accordion'
    | 'tab-panel'
    | 'tabs'
    | 'card';
};

export type ContentNode =
  | { type: 'text'; text: string }
  | { type: 'element'; tag: string; attrs: ContentAttributes; children: ContentNode[] };

export type LocalContentPage = {
  slug: string;
  title: string;
  localPath: string;
  kind: 'page' | 'post';
  date: string;
  modified: string;
  nodes: ContentNode[];
  forms: {
    id: string;
    kind: 'contact' | 'comments';
    fields: { name: string; type: string; label: string; required: boolean; options: string[] }[];
  }[];
  categorySlugs: string[];
};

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
export const localContentPages = (siteCatalog.pages as LocalContentPage[]).filter(
  (page) => !isRemovedPublicationSlug(page.slug),
);
export function getLocalContentPage(slug: string): LocalContentPage | undefined {
  return localContentPages.find((page) => page.slug === slug);
}
