import { buildImportReview } from './import-review.mjs';

// Logical review keys are not Payload IDs or necessarily valid persistent slugs.
const fields = {
  categories: {},
  entries: { categories: ['categories', true], cover: ['media', false] },
  services: { page: ['entries', false] },
  laboratories: { services: ['services', true], photos: ['media', true] },
  equipment: { laboratory: ['laboratories', false], photo: ['media', false] },
  people: { portrait: ['media', false] },
  partners: { logo: ['media', false] },
  publications: { people: ['people', true] },
  projects: {
    people: ['people', true],
    partners: ['partners', true],
    laboratories: ['laboratories', true],
  },
  media: {},
};

const idOf = (item) => item.collection + ':' + item.key;
const keyValid = (value) =>
  typeof value === 'string' && value.length > 0 && value.length <= 500 && !/[\s\\]/u.test(value);
const stableSlug = (value) =>
  typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 160;

export function reviewIdentityGraph(records) {
  const byId = new Map();
  const issues = [];
  const blocked = new Set();
  const fail = (id, code, field) => {
    issues.push({ id, code, ...(field ? { field } : {}) });
    blocked.add(id);
  };
  for (const record of records) {
    const id = idOf(record);
    if (
      !Object.hasOwn(fields, record.collection) ||
      !keyValid(record.key) ||
      !Array.isArray(record.relations) ||
      !Array.isArray(record.blockers) ||
      !['stable-source', 'review-required'].includes(record.identityStatus)
    ) {
      fail(id, 'invalid-record-contract');
      continue;
    }
    if (byId.has(id)) {
      fail(id, 'duplicate-identity');
      continue;
    }
    byId.set(id, record);
    if (record.blockers.length || record.identityStatus !== 'stable-source') blocked.add(id);
  }
  const edges = new Map();
  for (const [id, record] of byId) {
    const targets = [];
    const used = new Map();
    for (const relation of record.relations) {
      if (!relation || !Object.hasOwn(fields[record.collection], relation.field)) {
        fail(id, 'invalid-relation-field');
        continue;
      }
      const [collection, many] = fields[record.collection][relation.field];
      const target = idOf(relation);
      const previous = used.get(relation.field) ?? new Set();
      if (
        relation.collection !== collection ||
        !keyValid(relation.key) ||
        previous.has(target) ||
        (!many && previous.size)
      ) {
        fail(id, 'invalid-or-duplicate-relation', relation.field);
        continue;
      }
      previous.add(target);
      used.set(relation.field, previous);
      if (!byId.has(target)) fail(id, 'missing-target', relation.field);
      else targets.push(target);
    }
    edges.set(id, targets);
  }
  const visited = new Set();
  const active = new Set();
  const order = [];
  const visit = (id) => {
    if (visited.has(id)) return;
    if (active.has(id)) {
      fail(id, 'dependency-cycle');
      return;
    }
    active.add(id);
    for (const target of edges.get(id)) {
      visit(target);
      if (blocked.has(target)) blocked.add(id);
    }
    active.delete(id);
    visited.add(id);
    order.push(id);
  };
  for (const id of [...byId.keys()].sort()) visit(id);
  // A structurally invalid plan is never partly accepted.
  return {
    order,
    blocked: order.filter((id) => blocked.has(id) || issues.length > 0),
    issues,
  };
}

export function buildIdentityPlan(input) {
  const { catalog, infrastructure, categoryTitles, specialized, mediaAudit } = input;
  if (mediaAudit.integrityPassed !== true || mediaAudit.readyForImport !== false) {
    throw new Error('Media integrity evidence required');
  }
  const baseline = buildImportReview(catalog, infrastructure, categoryTitles);
  const records = baseline.records.map((record) => ({
    ...record,
    data: { ...record.data },
    relations: record.relations.map((relation) => ({ ...relation })),
    identityStatus: stableSlug(record.key) ? 'stable-source' : 'review-required',
    blockers: [...record.blockers, 'owner-not-resolved'],
  }));
  const unresolved = [];
  const deferred = baseline.deferred.filter(
    (item) => item.reason === 'archive-without-catalog-members',
  );
  deferred.push(
    { source: 'effective-pages', reason: 'editorial-body-and-visual-placement-review' },
    { source: 'teamRecords', reason: 'historical-biography-and-profile-fields-review' },
    { source: 'specialized-pages/projetos', reason: 'project-content-and-identity-review' },
    { source: 'media', reason: 'rights-alt-decoding-and-storage-review' },
  );
  const find = (collection, key) => {
    const record = records.find((item) => item.collection === collection && item.key === key);
    if (!record) throw new Error('Missing baseline record: ' + collection + ':' + key);
    return record;
  };
  const add = (collection, key, source, data, identityStatus, blockers) => {
    const record = {
      collection,
      key,
      source,
      data,
      identityStatus,
      blockers: [...blockers, 'owner-not-resolved'],
      relations: [],
    };
    records.push(record);
    return record;
  };
  const mediaPaths = new Set();
  for (const file of mediaAudit.files) {
    if (
      file.integrityPassed !== true ||
      !/^web\/public\/images\//.test(file.filename) ||
      !/^[a-f0-9]{64}$/.test(file.sha256) ||
      mediaPaths.has(file.filename)
    ) {
      throw new Error('Invalid or duplicate audited media');
    }
    mediaPaths.add(file.filename);
    add(
      'media',
      file.filename,
      file.filename,
      { sourcePath: file.filename, sha256: file.sha256, mime: file.mime, rights: 'unverified' },
      'review-required',
      [
        'media-storage-and-identity-review',
        'media-title-alt-and-rights-review',
        ...(!file.cmsCompatible ? ['media-format-incompatible'] : []),
      ],
    );
  }
  // An exact source path identifies a candidate, not an authorized upload.
  const photo = (record, field, src, source) => {
    const key = typeof src === 'string' ? 'web/public' + src : null;
    if (!mediaPaths.has(key)) {
      unresolved.push({ record: idOf(record), field, source, src: src ?? null });
      record.blockers.push('unresolved-media-reference');
      return;
    }
    if (record.relations.some((relation) => relation.field === field && relation.key === key)) {
      unresolved.push({ record: idOf(record), field, source, src, reason: 'repeated-reference' });
      record.blockers.push('repeated-media-reference-review');
      return;
    }
    record.relations.push({ field, collection: 'media', key });
  };

  for (const post of input.posts.posts) {
    const record = find('entries', post.slug);
    if (post.status !== 'recognized') {
      record.blockers.push('unrecognized-post');
      continue;
    }
    if (post.cover) {
      const image = post.cover.review.images;
      if (image.length !== 1) throw new Error('Unexpected cover structure');
      photo(record, 'cover', image[0].original, post.cover.sourceRoots[0]);
    }
    // Nested block relationships require the final body and ordering contract.
    if (post.body.review.images.length) record.blockers.push('body-media-placement-review');
  }

  for (const [index, lab] of infrastructure.labs.entries()) {
    const record = find('laboratories', lab.slug);
    lab.photos.forEach((item, position) =>
      photo(
        record,
        'photos',
        input.reportPhotoPath(item.id),
        'labs/' + index + '/photos/' + position,
      ),
    );
    for (const [position, item] of lab.equipment.entries()) {
      photo(
        find('equipment', 'lab-' + lab.slug + '-' + item.item),
        'photo',
        input.reportPhotoPath(item.photo),
        'labs/' + index + '/equipment/' + position,
      );
    }
  }
  infrastructure.common.forEach((item, index) =>
    photo(
      find('equipment', 'common-' + item.item),
      'photo',
      input.reportPhotoPath(item.photo),
      'common/' + index,
    ),
  );
  infrastructure.software.forEach((item, index) =>
    add(
      'equipment',
      'software/' + index,
      'infrastructure/software/' + index,
      { title: item.name, kind: 'software' },
      'review-required',
      ['software-stable-identity-review'],
    ),
  );

  const page = (slug) => {
    const matches = specialized.pages.filter((item) => item.slug === slug);
    if (matches.length !== 1) throw new Error('Missing or duplicate specialized page: ' + slug);
    return matches[0];
  };
  const seenPeople = new Set();
  for (const [index, person] of input.currentTeam.entries()) {
    if (!stableSlug(person.slug) || seenPeople.has(person.slug)) {
      throw new Error('Invalid current identity');
    }
    seenPeople.add(person.slug);
    const record = add(
      'people',
      person.slug,
      'currentTeam/' + index,
      { title: person.name, membership: 'current' },
      'stable-source',
      ['profile-fields-and-authorization-review'],
    );
    photo(record, 'portrait', person.photo, record.source + '/photo');
  }
  for (const group of page('quem-somos').directory.formerGroups) {
    for (const person of group.members) {
      if (person.key && (!stableSlug(person.key) || seenPeople.has(person.key)))
        throw new Error('Invalid or overlapping former identity');
      if (person.key) seenPeople.add(person.key);
      add(
        'people',
        person.key ?? person.source,
        person.source,
        { title: person.name, membership: 'former', trainingGroup: group.id },
        person.key ? 'stable-source' : 'review-required',
        ['historical-profile-review', ...(!person.key ? ['missing-stable-identity'] : [])],
      );
    }
  }
  for (const group of page('parceiros').groups) {
    for (const partner of group.records) {
      const record = add(
        'partners',
        partner.source,
        partner.source,
        { title: partner.label, sourceCategory: group.key },
        'review-required',
        ['partner-stable-identity-review'],
      );
      photo(record, 'logo', partner.logo.src, partner.source + '/image');
    }
  }
  for (const group of page('publicacoes').groups) {
    for (const publication of group.records) {
      add(
        'publications',
        'number/' + publication.number,
        publication.source,
        {
          title: publication.title,
          year: group.year,
          authors: publication.authors.map((author) => ({ ...author })),
          citationSource: publication.citationSource,
        },
        'review-required',
        ['publication-stable-identity-and-citation-review', 'author-relationship-review'],
      );
    }
  }
  for (const card of page('projetos').cards) {
    add(
      'projects',
      card.sourceRoot,
      'projetos/' + card.sourceRoot,
      { sourceRoot: card.sourceRoot },
      'review-required',
      ['project-title-and-identity-review', 'project-relationship-review'],
    );
  }
  const graph = reviewIdentityGraph(records);
  const summary = {
    records: records.length,
    collections: Object.fromEntries(
      Object.keys(fields).map((collection) => [
        collection,
        records.filter((record) => record.collection === collection).length,
      ]),
    ),
    stableSourceKeys: records.filter((record) => record.identityStatus === 'stable-source').length,
    reviewRequired: records.filter((record) => record.identityStatus === 'review-required').length,
    relations: records.reduce((total, record) => total + record.relations.length, 0),
    unresolved: unresolved.length,
    blocked: graph.blocked.length,
    errors: graph.issues.length + baseline.issues.length,
  };
  return {
    readyForImport: false,
    summary,
    records,
    unresolved,
    deferred,
    graph,
    issues: baseline.issues,
    globalBlockers: [
      'editorial-owner-not-resolved',
      'mandatory-ci-pending',
      'not-a-payload-contract',
    ],
  };
}
