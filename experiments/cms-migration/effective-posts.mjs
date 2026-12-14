import { extractPostArticle, postExcerpt } from '../../web/src/lib/post-article.ts';
import { transformEditorial } from './semantic-transformation.mjs';

function indexSource(nodes) {
  if (!Array.isArray(nodes)) throw new Error('Invalid source nodes.');
  const paths = new Map();
  const textPaths = [];
  function walk(node, path) {
    if (!node || typeof node !== 'object' || paths.has(node)) {
      throw new Error('Invalid or repeated source node: ' + path);
    }
    paths.set(node, path);
    if (node.type === 'text' && typeof node.text === 'string') textPaths.push(path);
    else if (node.type === 'element' && Array.isArray(node.children)) {
      node.children.forEach((child, index) => walk(child, path + '/children/' + index));
    } else throw new Error('Unknown source node: ' + path);
  }
  nodes.forEach((node, index) => walk(node, 'nodes/' + index));
  return { paths, textPaths };
}

// Projected paths nodes/N/... resolve through sourceRoots[N] in the original page.
function project(page, nodes, paths, manifest) {
  const sourceRoots = nodes.map((node) => {
    const path = paths.get(node);
    if (!path) throw new Error('Extractor returned a node outside the original page.');
    return path;
  });
  return {
    sourceRoots,
    review: transformEditorial({ ...page, nodes, forms: [] }, manifest),
  };
}

function covers(root, path) {
  return path === root || path.startsWith(root + '/');
}

export function reviewEffectivePosts(catalog, manifest) {
  const seen = new Set();
  const posts = [];
  for (const page of catalog.pages) {
    if (page.kind !== 'post') continue;
    if (seen.has(page.slug)) throw new Error('Duplicate post slug: ' + page.slug);
    seen.add(page.slug);
    const { paths, textPaths } = indexSource(page.nodes);
    const article = extractPostArticle(page);
    const metadata = {
      slug: page.slug,
      title: page.title,
      localPath: page.localPath,
      sourceDate: page.date,
      sourceModified: page.modified,
      categorySlugs: [...page.categorySlugs],
      formSources: page.forms.map((_, index) => 'forms/' + index),
    };
    if (!article) {
      posts.push({
        ...metadata,
        status: 'unrecognized',
        unresolvedTextSources: textPaths,
        readyForImport: false,
      });
      continue;
    }
    const body = project(page, article.body, paths, manifest);
    const cover = article.image ? project(page, [article.image], paths, manifest) : null;
    const roots = [...body.sourceRoots, ...(cover?.sourceRoots ?? [])];
    if (roots.some((root, index) => roots.some((other, i) => i !== index && covers(root, other)))) {
      throw new Error('Overlapping selected source nodes: ' + page.slug);
    }
    const events = page.categorySlugs.includes('eventos');
    posts.push({
      ...metadata,
      status: 'recognized',
      readyForImport: false,
      presentation: {
        category: events ? 'Eventos' : 'Notícias e atividades',
        backPath: events ? '/eventos/' : '/ultimas-noticias/',
        dateInput: page.date.slice(0, 10),
        excerpt: postExcerpt(page),
        archiveNote: article.body.length
          ? null
          : 'Esta publicação contém apenas o registro fotográfico original.',
        coverAlt: article.image
          ? article.image.attrs.alt?.trim() ||
            'Imagem de arquivo relacionada à publicação: ' + page.title
          : null,
      },
      cover,
      body,
      excludedTextSources: textPaths.filter((path) => !roots.some((root) => covers(root, path))),
      issues: [
        ...(!cover && !article.body.length ? ['empty-article-review'] : []),
        ...(page.forms.length ? ['historical-forms-review'] : []),
      ],
    });
  }
  return { readyForImport: false, posts };
}
