// Medição somente leitura. IDs simulados não são relações resolvidas nem dados importáveis.
import { readFileSync } from 'node:fs';
import { reviewEffectivePages } from './effective-pages.mjs';
import { loadEffectivePageSources } from './effective-pages-sources.mjs';
import { reviewEffectivePosts } from './effective-posts.mjs';
import { loadDraftStructureContract } from './payload-contract-schema.mjs';

const maxId = 2147483647;
const bySlug = (records) => new Map(records.map((record) => [record.slug, record]));
const max = (items) => Math.max(0, ...items);

export function measureDraftCompatibility(catalog, pages, posts, manifest, contract) {
  const { validDraftStructure, draftJsonBytes, DRAFT_STRUCTURE_MAX_BYTES, DRAFT_REQUEST_MAX_BYTES: requestLimit } = contract;
  if (pages.readyForImport !== false || posts.readyForImport !== false)
    throw new Error('Projeção de medição deve permanecer não autorizada.');
  const pageMap = bySlug(pages.pages);
  const postMap = bySlug(posts.posts);
  const mediaPaths = new Set(manifest.map((item) => item.filename));
  const mediaIds = new Map();
  const categoryIds = new Map();
  const symbolicId = (map, key) => {
    if (!map.has(key)) map.set(key, maxId - map.size);
    return map.get(key);
  };
  const seen = new Set();
  const entries = catalog.pages.map((entry) => {
    if (seen.has(entry.slug)) throw new Error('Entrada duplicada na medição.');
    seen.add(entry.slug);
    const isPage = entry.kind === 'page';
    const projection = (isPage ? pageMap : postMap).get(entry.slug);
    if (!projection || !['page', 'post'].includes(entry.kind))
      throw new Error('Projeção ausente: ' + entry.slug);
    const sourceBlocks = isPage ? projection.blocks : projection.body?.review.blocks;
    if (!Array.isArray(sourceBlocks)) throw new Error('Corpo não reconhecido: ' + entry.slug);
    const unresolved = new Set();
    const image = (src, alt, caption) => {
      if (typeof src !== 'string' || !mediaPaths.has('web/public' + src))
        unresolved.add(typeof src === 'string' ? src : '(ausente)');
      return { blockType: 'image', media: symbolicId(mediaIds, src), alt, caption: caption ?? '' };
    };
    const runs = (values) => values.map((run) => ({ ...run, href: run.href ?? '' }));
    const body = sourceBlocks.map(({ data, mediaRef }) => {
      switch (data.blockType) {
        case 'paragraph': return { ...data, runs: runs(data.runs) };
        case 'list': return { ...data, items: data.items.map((item) => ({ ...item, runs: runs(item.runs) })) };
        case 'heading': return { ...data };
        case 'image': return image(mediaRef, data.alt, data.caption);
        default: throw new Error('Bloco não reconhecido: ' + entry.slug);
      }
    });
    const categories = entry.categorySlugs.map((slug) => symbolicId(categoryIds, slug));
    const selectedMedia = isPage
      ? projection.media.map((item) => image(item.src, item.alt, item.caption))
      : (projection.cover?.review.images ?? []).map((item) => image(item.original, projection.presentation.coverAlt, ''));
    const summary = isPage ? '' : projection.presentation.excerpt;
    function measure(blocks) {
      const structure = { body: blocks, categories };
      const allRuns = blocks.flatMap((block) => block.blockType === 'paragraph' ? [block.runs]
        : block.blockType === 'list' ? block.items.map((item) => item.runs) : []);
      const create = { command: 'create', slug: entry.slug, kind: entry.kind, title: entry.title, summary, ...structure };
      const update = { command: 'update', id: maxId, revision: maxId, title: entry.title, summary, ...structure };
      const structureBytes = draftJsonBytes(structure);
      const createBytes = draftJsonBytes(create);
      const updateBytes = draftJsonBytes(update);
      return {
        blocks: blocks.length,
        categories: categories.length,
        images: blocks.filter((block) => block.blockType === 'image').length,
        maxRuns: max(allRuns.map((group) => group.length)),
        maxRunChars: max(allRuns.flatMap((group) => group.map((run) => run.text.length))),
        maxListItems: max(blocks.filter((block) => block.blockType === 'list').map((block) => block.items.length)),
        structureBytes, createBytes, updateBytes,
        validStructure: validDraftStructure(structure),
        fitsRequest: Math.max(createBytes, updateBytes) <= requestLimit,
        rejectedBlocks: blocks.flatMap((block, index) =>
          validDraftStructure({ body: [block], categories: [] }) ? [] : [index + 1]),
      };
    }
    return {
      slug: entry.slug, kind: entry.kind,
      projectedBlocks: sourceBlocks.length,
      selectedMedia: selectedMedia.length,
      unresolvedMedia: [...unresolved].sort(),
      projectionIssues: [...(projection.issues ?? [])],
      deferredReferences: isPage ? projection.references.length : (projection.excludedTextSources?.length ?? 0),
      bodyOnly: measure(body),
      withSelectedMedia: measure([...body, ...selectedMedia]),
    };
  });
  if (entries.length !== pageMap.size + postMap.size || pages.pages.length !== pageMap.size || posts.posts.length !== postMap.size)
    throw new Error('Cobertura de projeções divergente.');
  const metrics = entries.map((entry) => entry.withSelectedMedia);
  return {
    schemaVersion: 1,
    readyForImport: false,
    simulatedRelations: true,
    scope: 'effective-projection-sizing-only',
    limits: { structureBytes: DRAFT_STRUCTURE_MAX_BYTES, requestBytes: requestLimit },
    entries,
    summary: {
      entries: entries.length,
      pages: entries.filter((entry) => entry.kind === 'page').length,
      posts: entries.filter((entry) => entry.kind === 'post').length,
      rejectedBodyOnly: entries.filter((entry) => !entry.bodyOnly.validStructure).length,
      rejectedStructure: metrics.filter((item) => !item.validStructure).length,
      rejectedRequest: metrics.filter((item) => !item.fitsRequest).length,
      maxBlocks: max(metrics.map((item) => item.blocks)),
      maxStructureBytes: max(metrics.map((item) => item.structureBytes)),
      maxRequestBytes: max(metrics.map((item) => Math.max(item.createBytes, item.updateBytes))),
      maxRuns: max(metrics.map((item) => item.maxRuns)),
      maxRunChars: max(metrics.map((item) => item.maxRunChars)),
      maxListItems: max(metrics.map((item) => item.maxListItems)),
      unresolvedMediaEntries: entries.filter((entry) => entry.unresolvedMedia.length).length,
    },
  };
}

export async function loadDraftCompatibilityReport() {
  const input = loadEffectivePageSources();
  const manifest = JSON.parse(readFileSync(new URL('../../web/tests/fixtures/asset-manifest.json', import.meta.url), 'utf8'));
  return measureDraftCompatibility(
    input.catalog,
    reviewEffectivePages(input),
    reviewEffectivePosts(input.catalog, manifest),
    manifest,
    await loadDraftStructureContract(),
  );
}
