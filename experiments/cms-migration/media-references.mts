// Inventário de usos, não deduplicação de entidades nem autorização de direitos.
import { reconcileReportPhotos } from './route-reconciliation.mts';

type Visual = { src?: unknown; alt?: unknown };
type Node = { type: string; tag?: string; attrs?: Visual; children?: readonly Node[] };
type Page = { slug: string; nodes: readonly Node[] };
type Part = {
  sourceRoots: readonly string[];
  review: { images: readonly { source: string; original: unknown }[] };
};
type Post = { slug: string } & (
  | { status: 'unrecognized' }
  | { status: 'recognized'; cover: Part | null; body: Part; presentation: { coverAlt: unknown } }
);
type Media = Visual & { source: string };
type Portrait = { source: string; key: string; portrait: Visual };
type Specialized = {
  slug: string;
  directory?: { current: readonly Portrait[] };
  coordination?: { key: string };
  hangar?: { photo: Media };
  groups?: readonly { records: readonly { source: string; logo: Visual }[] }[];
};
type Input = {
  catalog: { pages: readonly Page[] };
  currentTeam: readonly { slug: string; name: string }[];
  visuals: Readonly<Record<string, Visual>>;
  infrastructure: Parameters<typeof reconcileReportPhotos>[0];
  manifest: Parameters<typeof reconcileReportPhotos>[1];
};
type Scope = 'catalog' | 'effective-post' | 'effective-page' | 'portrait' | 'partner-logo'
  | 'technical-visual' | 'hangar' | 'report-inventory';
type Reference = { scope: Scope; source: string; src: unknown; alt: unknown; required: boolean };

// Only traverse canonical node indexes, never arbitrary object properties.
function originalImage(page: Page, path: string): Node & { attrs: Visual } {
  if (!/^nodes\/(0|[1-9]\d*)(?:\/children\/(0|[1-9]\d*))*$/.test(path)) {
    throw new Error('Invalid original media path: ' + path);
  }
  const parts = path.split('/');
  let node = page.nodes[Number(parts[1])];
  for (let index = 3; index < parts.length; index += 2) {
    node = node?.children?.[Number(parts[index])];
  }
  if (!node || node.type !== 'element' || node.tag !== 'img' || !node.attrs) {
    throw new Error('Missing original media node: ' + path);
  }
  return { ...node, attrs: node.attrs };
}

export function collectMediaReferences(
  input: Input,
  posts: { posts: readonly Post[] },
  pages: { pages: readonly { slug: string; media: readonly Media[] }[] },
  specialized: { pages: readonly Specialized[] },
) {
  const refs: Reference[] = [];
  const add = (scope: Scope, source: string, src: unknown, alt: unknown, required = true) =>
    refs.push({ scope, source, src: src ?? null, alt: alt ?? null, required });
  const walk = (node: Node, source: string): void => {
    if (node.type !== 'element') return;
    if (!node.attrs || !Array.isArray(node.children)) throw new Error('Invalid catalog node: ' + source);
    if (node.tag === 'img') add('catalog', source, node.attrs.src, node.attrs.alt);
    node.children.forEach((child: Node, index: number) => walk(child, source + '/children/' + index));
  };
  for (const page of input.catalog.pages) {
    page.nodes.forEach((node, index) => walk(node, page.slug + '/nodes/' + index));
  }
  for (const post of posts.posts) {
    if (post.status !== 'recognized') throw new Error('Unrecognized post: ' + post.slug);
    for (const part of [post.cover, post.body]) {
      if (!part) continue;
      for (const image of part.review.images) {
        if (!/^nodes\/(0|[1-9]\d*)(?:\/children\/(0|[1-9]\d*))*$/.test(image.source)) {
          throw new Error('Invalid projected media path: ' + image.source);
        }
        const [, index, ...tail] = image.source.split('/');
        const root = part.sourceRoots[Number(index)];
        if (!root) throw new Error('Missing projected media root: ' + image.source);
        const path = [root, ...tail].join('/');
        const page = input.catalog.pages.find((item) => item.slug === post.slug);
        if (!page) throw new Error('Missing media source page: ' + post.slug);
        const original = originalImage(page, path);
        if ((original.attrs.src ?? null) !== (image.original ?? null)) {
          throw new Error('Projected media source mismatch: ' + path);
        }
        const alt = part === post.cover ? post.presentation.coverAlt : original.attrs.alt;
        add('effective-post', post.slug + '/' + path, image.original, alt);
      }
    }
  }
  for (const page of pages.pages) {
    for (const media of page.media) {
      add('effective-page', page.slug + '/' + media.source, media.src, media.alt);
    }
  }
  const about = specialized.pages.find((page) => page.slug === 'quem-somos');
  const partners = specialized.pages.find((page) => page.slug === 'parceiros');
  if (!about?.directory || !about.coordination || !about.hangar || !partners?.groups) {
    throw new Error('Missing specialized media sources');
  }
  for (const person of about.directory.current) {
    add('portrait', person.source, person.portrait.src, person.portrait.alt);
  }
  const coordinator = about.directory.current.find(
    (person) => person.key === about.coordination?.key,
  );
  const original = input.currentTeam.find((person) => person.slug === coordinator?.key);
  if (!coordinator || !original) throw new Error('Missing coordinator media source');
  add(
    'portrait',
    'coordination/' + coordinator.source,
    coordinator.portrait.src,
    'Retrato institucional do Prof. Dr. ' + original.name,
  );
  for (const group of partners.groups) {
    for (const partner of group.records) {
      add('partner-logo', partner.source, partner.logo.src, partner.logo.alt);
    }
  }
  for (const [slug, visual] of Object.entries(input.visuals)) {
    add('technical-visual', slug, visual.src, visual.alt);
  }
  add('hangar', about.hangar.photo.source, about.hangar.photo.src, about.hangar.photo.alt, false);
  const report = reconcileReportPhotos(input.infrastructure, input.manifest);
  if (report.issues.length) throw new Error('Invalid report photo references');
  for (const photo of report.references) {
    // The historical report cites photos that were never incorporated in the local catalog.
    add('report-inventory', photo.source, photo.filename.slice('web/public'.length), null, false);
  }
  return refs;
}
