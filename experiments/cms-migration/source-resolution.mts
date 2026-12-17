import { fingerprint } from './canonical-fingerprint.mts';

type SourceRecord = {
  collection: string; key: string; source: string; identityStatus: string;
  data: Record<string, unknown>; blockers: readonly string[];
};
type SourcePlan = { readyForImport: boolean; summary: { errors: number }; records: readonly SourceRecord[] };
type SourceInput = { infrastructure: {
  labs: readonly { slug: string; code: string; name: string; pnipe?: unknown; pages: unknown }[];
  software: readonly { name: string; vendor: unknown; license: unknown }[];
} };
type PostSources = { posts: readonly {
  slug: string; status: string; sourceDate: unknown;
  presentation: { excerpt: unknown; dateInput: unknown; archiveNote: unknown };
}[] };
type PublicationGroup = { year: number; records: readonly {
  number: number; title: string; citationSource: string; source: string; authors: readonly { name: string }[];
}[] };
type TextRun = { text: string; format: string; href?: unknown };
type SourceBlock = { source: string; data: { blockType: string; text?: unknown; runs?: readonly TextRun[] } };
type ProjectCard = { sourceRoot: string; review: { blocks: readonly SourceBlock[] } };
type SpecializedSources = { pages: readonly { slug: string; groups?: readonly PublicationGroup[]; cards?: readonly ProjectCard[] }[] };
type Field = 'summary' | 'registryUrl' | 'citation' | 'title' | 'description';
type Method = 'existing-display-excerpt' | 'exact-source' | 'composed-display-citation' | 'second-card-heading' | 'exact-projected-text';
type Evidence = { id: string; field: Field; source: string; method: Method; valueFingerprint: string };
type Detail = { id: string; source: string; values: Record<string, unknown> };

// Source-backed field candidates, not identity approval or permission to write.
export function resolveSourceFields<P extends SourcePlan>(plan: P, input: SourceInput, posts: PostSources, specialized: SpecializedSources) {
  if (plan.readyForImport !== false || plan.summary.errors !== 0)
    throw new Error('Invalid source review plan');
  const records = plan.records.map((record) => ({
    ...record,
    data: { ...record.data },
    blockers: [...record.blockers],
  }));
  const byId = new Map(records.map((record) => [record.collection + ':' + record.key, record]));
  if (byId.size !== records.length) throw new Error('Duplicate source identity');
  const evidence: Evidence[] = [];
  const details: Detail[] = [];
  const find = (collection: string, key: string) => {
    const id = collection + ':' + key;
    const record = byId.get(id);
    if (!record) throw new Error('Missing source identity: ' + id);
    return record;
  };
  const put = (record: SourceRecord, field: Field, value: unknown, source: string, method: Method, max: number) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
      throw new Error('Invalid source field: ' + record.source + '/' + field);
    if (Object.hasOwn(record.data, field) && record.data[field] !== value)
      throw new Error('Conflicting source field: ' + field);
    record.data[field] = value;
    evidence.push({
      id: record.collection + ':' + record.key,
      field,
      source,
      method,
      valueFingerprint: fingerprint(value),
    });
  };
  const detail = (record: SourceRecord, source: string, values: Record<string, unknown>) =>
    details.push({ id: record.collection + ':' + record.key, source, values });
  for (const post of posts.posts) {
    if (post.status !== 'recognized') throw new Error('Unrecognized editorial source');
    const record = find('entries', post.slug);
    if (record.data.kind !== 'post' || record.data.sourceDate !== post.sourceDate)
      throw new Error('Post source mismatch');
    put(
      record,
      'summary',
      post.presentation.excerpt,
      'post-article.ts#postExcerpt/' + post.slug,
      'existing-display-excerpt',
      600,
    );
    // Original timestamps have no explicit timezone. Preserve displayed day, not an invented instant.
    detail(record, 'effective-posts/' + post.slug, {
      displayDate: post.presentation.dateInput,
      originalDate: post.sourceDate,
      archiveNote: post.presentation.archiveNote,
    });
  }
  for (const lab of input.infrastructure.labs) {
    const record = find('laboratories', lab.slug);
    if (record.data.code !== lab.code || record.data.title !== lab.name)
      throw new Error('Laboratory source mismatch');
    if (lab.pnipe !== undefined)
      put(record, 'registryUrl', lab.pnipe, record.source + '/pnipe', 'exact-source', 2048);
    detail(record, record.source, { reportPages: lab.pages });
  }
  for (const [index, software] of input.infrastructure.software.entries()) {
    const record = find('equipment', 'software/' + index);
    if (record.data.title !== software.name) throw new Error('Software source mismatch');
    // Vendor and license are not manufacturer or model. Preserve separately for schema review.
    detail(record, record.source, { vendor: software.vendor, license: software.license });
  }
  const page = (slug: string) => {
    const matches = specialized.pages.filter((item) => item.slug === slug);
    if (matches.length !== 1 || !matches[0]) throw new Error('Specialized source missing: ' + slug);
    return matches[0];
  };
  const groups = page('publicacoes').groups;
  if (!groups) throw new Error('Specialized publication groups missing');
  for (const group of groups) {
    for (const publication of group.records) {
      const record = find('publications', 'number/' + publication.number);
      if (
        record.data.title !== publication.title ||
        record.data.year !== group.year ||
        record.data.citationSource !== publication.citationSource ||
        fingerprint(record.data.authors) !== fingerprint(publication.authors)
      )
        throw new Error('Publication source mismatch');
      // A composed display citation, not a verbatim transcription or verified DOI.
      const citation =
        publication.authors.map((author) => author.name).join('; ') +
        ' . ' +
        publication.title +
        '. ' +
        publication.citationSource +
        ', ' +
        group.year +
        '.';
      put(record, 'citation', citation, publication.source, 'composed-display-citation', 2000);
    }
  }
  const cards = page('projetos').cards;
  if (!cards) throw new Error('Specialized project cards missing');
  for (const card of cards) {
    const record = find('projects', card.sourceRoot);
    const blocks = card.review.blocks;
    const [area, heading, description] = blocks;
    if (
      blocks.length !== 3 || !area || !heading || !description ||
      area.data.blockType !== 'heading' ||
      heading.data.blockType !== 'heading' ||
      description.data.blockType !== 'paragraph' ||
      !description.data.runs || description.data.runs.some((run) => run.format !== 'plain' || run.href)
    )
      throw new Error('Project text structure changed');
    const source = (block: SourceBlock) => 'projetos/' + card.sourceRoot + block.source.slice('nodes/0'.length);
    put(record, 'title', heading.data.text, source(heading), 'second-card-heading', 300);
    put(
      record,
      'description',
      description.data.runs.map((run) => run.text).join(''),
      source(description),
      'exact-projected-text',
      16000,
    );
    detail(record, source(area), { areaHeading: area.data.text });
  }
  // One source review task per record, anchored to the candidate content.
  const decisions = records.map((record) => ({
    id: record.collection + ':' + record.key,
    source: record.source,
    candidateFingerprint: fingerprint(record),
    identityDecision:
      record.collection === 'media'
        ? 'media-path-and-storage-identity'
        : record.identityStatus === 'stable-source'
          ? 'confirm-source-key'
          : 'approve-persistent-slug',
    ownerDecision: 'pending' as const,
    authorization: 'pending' as const,
    blockers: [...new Set(record.blockers)].sort(),
  }));
  return {
    plan: { ...plan, records },
    review: {
      readyForImport: false as const,
      originalIdentityFingerprint: fingerprint(plan),
      enrichedIdentityFingerprint: fingerprint({ ...plan, records }),
      summary: {
        records: records.length,
        enrichedRecords: new Set(evidence.map((item) => item.id)).size,
        resolvedFieldCandidates: evidence.length,
        slugDecisions: decisions.filter(
          (item) => item.identityDecision === 'approve-persistent-slug',
        ).length,
        mediaIdentityDecisions: decisions.filter(
          (item) => item.identityDecision === 'media-path-and-storage-identity',
        ).length,
        ownerDecisions: decisions.length,
        authorized: 0 as const,
      },
      evidence,
      details,
      decisions,
    },
  };
}
