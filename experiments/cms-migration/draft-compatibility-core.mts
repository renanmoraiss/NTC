// Medição somente leitura. IDs simulados não são relações resolvidas nem dados importáveis.
import type * as DraftContract from '../cms-native-next/native-draft-structure-contract.mts';

type Contract = Pick<typeof DraftContract,
  'validDraftStructure' | 'draftJsonBytes' | 'DRAFT_STRUCTURE_MAX_BYTES' | 'DRAFT_REQUEST_MAX_BYTES'>;
type Run = { text: string; format: string; href?: string | null };
type TextBlock =
  | { blockType: 'paragraph'; runs: readonly Run[] }
  | { blockType: 'list'; style: string; items: readonly { runs: readonly Run[] }[] }
  | { blockType: 'heading'; level: string; text: string };
type SourceBlock = {
  data: TextBlock | { blockType: 'image'; alt: unknown; caption?: unknown };
  mediaRef?: string;
};
type MeasuredBlock = TextBlock | { blockType: 'image'; media: number; alt: unknown; caption: unknown };
type Entry = { slug: string; title: string; kind: string; categorySlugs: readonly string[] };
type PageProjection = {
  slug: string;
  blocks: readonly SourceBlock[];
  media: readonly { src: string; alt: string; caption?: string | null }[];
  issues?: readonly unknown[];
  references: readonly unknown[];
};
type PostProjection = {
  slug: string;
  body?: { review: { blocks: readonly SourceBlock[] } };
  cover?: { review: { images: readonly { original: unknown }[] } } | null;
  presentation?: { coverAlt: string | null; excerpt: string };
  issues?: readonly unknown[];
  excludedTextSources?: readonly unknown[];
};
type Report<T> = { readyForImport: boolean } & T;
const maxId = 2147483647;
const bySlug = <T extends { slug: string }>(records: readonly T[]) =>
  new Map(records.map((record) => [record.slug, record]));
const max = (items: readonly number[]) => Math.max(0, ...items);

export function measureDraftCompatibility(
  catalog: { pages: readonly Entry[] },
  pages: Report<{ pages: readonly PageProjection[] }>,
  posts: Report<{ posts: readonly PostProjection[] }>,
  manifest: readonly { filename: string }[],
  contract: Contract,
) {
  const { validDraftStructure, draftJsonBytes, DRAFT_STRUCTURE_MAX_BYTES,
    DRAFT_REQUEST_MAX_BYTES: requestLimit } = contract;
  if (pages.readyForImport !== false || posts.readyForImport !== false)
    throw new Error('Projeção de medição deve permanecer não autorizada.');
  const pageMap = bySlug(pages.pages);
  const postMap = bySlug(posts.posts);
  const mediaPaths = new Set(manifest.map((item) => item.filename));
  const mediaIds = new Map<unknown, number>();
  const categoryIds = new Map<unknown, number>();
  const symbolicId = (map: Map<unknown, number>, key: unknown): number => {
    const existing = map.get(key);
    if (existing !== undefined) return existing;
    const id = maxId - map.size;
    map.set(key, id);
    return id;
  };
  const seen = new Set<string>();
  const entries = catalog.pages.map((entry) => {
    if (seen.has(entry.slug)) throw new Error('Entrada duplicada na medição.');
    seen.add(entry.slug);
    const page = entry.kind === 'page' ? pageMap.get(entry.slug) : undefined;
    const post = entry.kind === 'post' ? postMap.get(entry.slug) : undefined;
    const projection = page ?? post;
    if (!projection) throw new Error('Projeção ausente: ' + entry.slug);
    const sourceBlocks = page ? page.blocks : post?.body?.review.blocks;
    if (!Array.isArray(sourceBlocks)) throw new Error('Corpo não reconhecido: ' + entry.slug);
    const unresolved = new Set<string>();
    const image = (src: unknown, alt: unknown, caption: unknown): MeasuredBlock => {
      if (typeof src !== 'string' || !mediaPaths.has('web/public' + src))
        unresolved.add(typeof src === 'string' ? src : '(ausente)');
      return { blockType: 'image', media: symbolicId(mediaIds, src), alt, caption: caption ?? '' };
    };
    const runs = (values: readonly Run[]) => values.map((run) => ({ ...run, href: run.href ?? '' }));
    const body = sourceBlocks.map(({ data, mediaRef }: SourceBlock): MeasuredBlock => {
      switch (data.blockType) {
        case 'paragraph': return { ...data, runs: runs(data.runs) };
        case 'list': return { ...data, items: data.items.map((item) => ({ ...item, runs: runs(item.runs) })) };
        case 'heading': return { ...data };
        case 'image': return image(mediaRef, data.alt, data.caption);
        default: throw new Error('Bloco não reconhecido: ' + entry.slug);
      }
    });
    const categories = entry.categorySlugs.map((slug) => symbolicId(categoryIds, slug));
    if (!page && !post?.presentation) throw new Error('Apresentação ausente: ' + entry.slug);
    const presentation = post?.presentation;
    const selectedMedia = page
      ? page.media.map((item) => image(item.src, item.alt, item.caption))
      : (post?.cover?.review.images ?? []).map((item) => image(item.original, presentation?.coverAlt, ''));
    const summary = page ? '' : presentation?.excerpt;
    function measure(blocks: readonly MeasuredBlock[]) {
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
        maxListItems: max(blocks.flatMap((block) => block.blockType === 'list' ? [block.items.length] : [])),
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
      deferredReferences: page ? page.references.length : (post?.excludedTextSources?.length ?? 0),
      bodyOnly: measure(body),
      withSelectedMedia: measure([...body, ...selectedMedia]),
    };
  });
  if (entries.length !== pageMap.size + postMap.size || pages.pages.length !== pageMap.size || posts.posts.length !== postMap.size)
    throw new Error('Cobertura de projeções divergente.');
  const metrics = entries.map((entry) => entry.withSelectedMedia);
  return {
    schemaVersion: 1 as const,
    readyForImport: false as const,
    simulatedRelations: true as const,
    scope: 'effective-projection-sizing-only' as const,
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
