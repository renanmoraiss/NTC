import { fingerprint } from './payload-contract.mts';

const slugText = (value) =>
  typeof value === 'string'
    ? value
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    : '';
const sha = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const idOf = (record) => record.collection + ':' + record.key;

function proposedSlug(record) {
  if (record.identityStatus === 'stable-source') return record.key;
  const title = slugText(record.data.title);
  if (!title) return null;
  switch (record.collection) {
    case 'people':
      return title;
    case 'equipment':
      return record.data.kind === 'software' ? 'software-' + title : null;
    case 'partners':
      return 'parceiro-' + title;
    case 'projects':
      return 'projeto-' + title;
    case 'publications': {
      const number = /^number\/([1-9][0-9]*)$/.exec(record.key);
      return number && Number.isInteger(record.data.year)
        ? 'publicacao-' + record.data.year + '-' + number[1]
        : null;
    }
    default:
      return null;
  }
}

// Proposals only. Once approved externally, identity must be frozen rather than regenerated
// from edited labels, renumbered citations, array positions or new versions of a file.
export function proposePersistentIdentities(plan, contract, collections, mediaAudit) {
  if (
    plan.readyForImport !== false ||
    plan.summary.errors !== 0 ||
    contract.readyForImport !== false ||
    contract.summary.fieldIssues !== 0 ||
    contract.identityFingerprint !== fingerprint(plan) ||
    contract.contractFingerprint !== fingerprint(contract.records) ||
    mediaAudit.integrityPassed !== true ||
    mediaAudit.readyForImport !== false
  )
    throw new Error('Identity proposal requires verified review inputs');

  const schema = new Map(collections.map((collection) => [collection.slug, collection]));
  const candidates = new Map(contract.records.map((record) => [record.id, record]));
  const files = new Map(mediaAudit.files.map((file) => [file.filename, file]));
  if (
    schema.size !== 10 ||
    collections.length !== schema.size ||
    candidates.size !== plan.records.length ||
    candidates.size !== contract.records.length ||
    files.size !== mediaAudit.files.length
  )
    throw new Error('Duplicate or incomplete proposal inputs');
  const proposals = [];
  const issues = [];
  const used = new Map();
  const mediaUsed = new Set();
  const seen = new Set();
  const names = new Map();
  const problem = (id, code) => issues.push({ id, code });

  for (const record of plan.records) {
    const id = idOf(record);
    const candidate = candidates.get(id);
    const collection = schema.get(record.collection);
    if (!candidate || !collection || seen.has(id)) throw new Error('Invalid proposal identity');
    seen.add(id);
    const item = {
      id,
      source: record.source,
      sourceFingerprint: fingerprint(record),
      candidateFingerprint: fingerprint(candidate),
      status: 'pending-review',
    };
    if (record.collection === 'media') {
      const file = files.get(record.key);
      if (
        !file ||
        !file.integrityPassed ||
        file.rights !== 'unverified' ||
        !sha(file.sha256) ||
        file.sha256 !== record.data.sha256 ||
        file.mime !== record.data.mime ||
        record.data.sourcePath !== record.key ||
        record.source !== record.key ||
        record.data.rights !== 'unverified'
      )
        throw new Error('Media proposal evidence mismatch');
      mediaUsed.add(record.key);
      const supported = collection.upload.mimeTypes.includes(file.mime);
      if (supported !== file.cmsCompatible) throw new Error('Media format contract mismatch');
      const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[
        file.mime
      ];
      const pathDigest = fingerprint(record.key);
      // Portable ASCII basename: path identity and byte revision remain distinct.
      const filename = supported ? 'ntc-' + pathDigest + '-' + file.sha256 + '.' + extension : null;
      if (filename && names.has(filename)) throw new Error('Storage filename collision');
      if (filename) names.set(filename, id);
      proposals.push({
        ...item,
        kind: 'media',
        pathDigest,
        byteDigest: file.sha256,
        bytes: file.bytes,
        mime: file.mime,
        proposedFilename: filename,
        rights: 'unverified',
        blockers: [
          'rights-authorization',
          'decode-and-storage',
          ...(!supported ? ['format-incompatible'] : []),
        ],
      });
      continue;
    }
    const field = collection.fields.find((value) => value.name === 'slug');
    const slug = proposedSlug(record);
    if (
      !field ||
      typeof slug !== 'string' ||
      typeof field.validate !== 'function' ||
      field.validate(slug) !== true
    )
      problem(id, 'invalid-slug-proposal');
    if (record.identityStatus === 'stable-source' && candidate.candidateFields.slug !== slug)
      problem(id, 'stable-slug-mismatch');
    const key = record.collection + ':' + slug;
    if (slug && used.has(key)) {
      problem(id, 'slug-collision');
      problem(used.get(key), 'slug-collision');
    }
    if (slug) used.set(key, id);
    proposals.push({
      ...item,
      kind: record.identityStatus === 'stable-source' ? 'existing-source-slug' : 'proposed-slug',
      proposedSlug: slug,
    });
  }
  if (mediaUsed.size !== files.size) throw new Error('Unrepresented audited media');
  const invalid = new Set(issues.map((issue) => issue.id));
  for (const proposal of proposals)
    if (invalid.has(proposal.id)) proposal.status = 'conflict-review';
  return {
    readyForImport: false,
    identityFingerprint: contract.identityFingerprint,
    contractFingerprint: contract.contractFingerprint,
    proposalFingerprint: fingerprint(proposals),
    summary: {
      records: proposals.length,
      existingSourceSlugs: proposals.filter((item) => item.kind === 'existing-source-slug').length,
      newSlugProposals: proposals.filter((item) => item.kind === 'proposed-slug').length,
      mediaIdentities: mediaUsed.size,
      mediaFilenameProposals: names.size,
      incompatibleMedia: mediaUsed.size - names.size,
      conflicts: invalid.size,
      authorized: 0,
    },
    proposals,
    issues,
  };
}
