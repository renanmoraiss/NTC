// Inventário de usos, não deduplicação de entidades nem autorização de direitos.
import { reconcileReportPhotos } from './route-reconciliation.mjs';

export function collectMediaReferences(input, posts, pages, specialized) {
  const refs = [];
  const add = (scope, source, src, alt, required = true) =>
    refs.push({ scope, source, src: src ?? null, alt: alt ?? null, required });
  const walk = (node, source) => {
    if (node.type !== 'element') return;
    if (node.tag === 'img') add('catalog', source, node.attrs.src, node.attrs.alt);
    node.children.forEach((child, index) => walk(child, source + '/children/' + index));
  };
  for (const page of input.catalog.pages) {
    page.nodes.forEach((node, index) => walk(node, page.slug + '/nodes/' + index));
  }
  for (const post of posts.posts) {
    if (post.status !== 'recognized') throw new Error('Unrecognized post: ' + post.slug);
    for (const part of [post.cover, post.body]) {
      if (!part) continue;
      for (const image of part.review.images) {
        const [, index, ...tail] = image.source.split('/');
        const path = [part.sourceRoots[Number(index)], ...tail].join('/');
        const page = input.catalog.pages.find((item) => item.slug === post.slug);
        const original = path.split('/').reduce((value, key) => value[key], page);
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
  for (const person of about.directory.current) {
    add('portrait', person.source, person.portrait.src, person.portrait.alt);
  }
  const coordinator = about.directory.current.find(
    (person) => person.key === about.coordination.key,
  );
  const original = input.currentTeam.find((person) => person.slug === coordinator.key);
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
