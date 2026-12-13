import { fingerprint } from './payload-contract.mjs';

// Source-backed field candidates, not identity approval or permission to write.
export function resolveSourceFields(plan, input, posts, specialized) {
  if (plan.readyForImport !== false || plan.summary.errors !== 0)
    throw new Error('Invalid source review plan');
  const records = plan.records.map((record) => ({
    ...record,
    data: { ...record.data },
    blockers: [...record.blockers],
  }));
  const byId = new Map(records.map((record) => [record.collection + ':' + record.key, record]));
  if (byId.size !== records.length) throw new Error('Duplicate source identity');
  const evidence = [];
  const details = [];
  const find = (collection, key) => {
    const id = collection + ':' + key;
    const record = byId.get(id);
    if (!record) throw new Error('Missing source identity: ' + id);
    return record;
  };
  const put = (record, field, value, source, method, max) => {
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
  const detail = (record, source, values) =>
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
  const page = (slug) => {
    const matches = specialized.pages.filter((item) => item.slug === slug);
    if (matches.length !== 1) throw new Error('Specialized source missing: ' + slug);
    return matches[0];
  };
  for (const group of page('publicacoes').groups) {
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
  for (const card of page('projetos').cards) {
    const record = find('projects', card.sourceRoot);
    const blocks = card.review.blocks;
    if (
      blocks.length !== 3 ||
      blocks[0].data.blockType !== 'heading' ||
      blocks[1].data.blockType !== 'heading' ||
      blocks[2].data.blockType !== 'paragraph' ||
      blocks[2].data.runs.some((run) => run.format !== 'plain' || run.href)
    )
      throw new Error('Project text structure changed');
    const [area, heading, description] = blocks;
    const source = (block) => 'projetos/' + card.sourceRoot + block.source.slice('nodes/0'.length);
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
    ownerDecision: 'pending',
    authorization: 'pending',
    blockers: [...new Set(record.blockers)].sort(),
  }));
  return {
    plan: { ...plan, records },
    review: {
      readyForImport: false,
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
        authorized: 0,
      },
      evidence,
      details,
      decisions,
    },
  };
}
