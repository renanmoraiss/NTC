import { idOf, identityCollections, reviewIdentityGraph, stableSlug } from './identity-graph.mts';

type Row = Record<string, unknown>;
type Relation = { field: string; collection: string; key: string };
type BaselineRecord = {
  collection: string;
  key: string;
  source: string;
  data: Row;
  relations: readonly Relation[];
  blockers: readonly string[];
};
type IdentityStatus = 'stable-source' | 'review-required';
type IdentityRecord = Omit<BaselineRecord, 'relations' | 'blockers'> & {
  relations: Relation[];
  blockers: string[];
  identityStatus: IdentityStatus;
};
type Deferred = { source: string; reason: string };
type Baseline = {
  records: readonly BaselineRecord[];
  deferred: readonly Deferred[];
  issues: readonly unknown[];
};
type Unresolved = {
  record: string;
  field: string;
  source: string;
  src: unknown;
  reason?: string;
};
type AuditedMedia = {
  filename: string;
  integrityPassed: boolean;
  sha256: string;
  mime: unknown;
  cmsCompatible: boolean;
};
type Image = { original: unknown };
type Post =
  | { slug: string; status: 'unrecognized' }
  | {
      slug: string;
      status: 'recognized';
      cover?: { review: { images: readonly Image[] }; sourceRoots: readonly string[] } | null;
      body: { review: { images: readonly unknown[] } };
    };
type Equipment = { item: number; photo: number };
type Infrastructure = {
  labs: readonly {
    slug: string;
    photos: readonly { id: number }[];
    equipment: readonly Equipment[];
  }[];
  common: readonly Equipment[];
  software: readonly { name: string }[];
};
type FormerPerson = { key?: string | null; source: string; name: string };
type Partner = { source: string; label: string; logo: { src: unknown } };
type Publication = { number: number | string; source: string; title: string; authors: readonly Row[]; citationSource: unknown };
type PageBySlug = {
  'quem-somos': { directory: { formerGroups: readonly { id: string; members: readonly FormerPerson[] }[] } };
  parceiros: { groups: readonly { key: string; records: readonly Partner[] }[] };
  publicacoes: { groups: readonly { year: number; records: readonly Publication[] }[] };
  projetos: { cards: readonly { sourceRoot: string }[] };
};
type Input = {
  infrastructure: Infrastructure;
  specialized: { pages: readonly { slug: string }[] };
  mediaAudit: { integrityPassed: boolean; readyForImport: boolean; files: readonly AuditedMedia[] };
  posts: { posts: readonly Post[] };
  currentTeam: readonly { slug: string; name: string; photo?: unknown }[];
  reportPhotoPath: (value: number) => unknown;
};

// The historical source readers and baseline builder are trusted local dependencies.
// This function produces review candidates only, never persistent IDs or write authority.
export function buildIdentityPlanCore(input: Input, loadBaseline: () => Baseline) {
  const { infrastructure, specialized, mediaAudit } = input;
  if (mediaAudit.integrityPassed !== true || mediaAudit.readyForImport !== false) {
    throw new Error('Media integrity evidence required');
  }
  const baseline = loadBaseline();
  const records: IdentityRecord[] = baseline.records.map((record) => ({
    ...record,
    data: { ...record.data },
    relations: record.relations.map((relation) => ({ ...relation })),
    identityStatus: stableSlug(record.key) ? 'stable-source' : 'review-required',
    blockers: [...record.blockers, 'owner-not-resolved'],
  }));
  const unresolved: Unresolved[] = [];
  const deferred = baseline.deferred.filter(
    (item) => item.reason === 'archive-without-catalog-members',
  );
  deferred.push(
    { source: 'effective-pages', reason: 'editorial-body-and-visual-placement-review' },
    { source: 'teamRecords', reason: 'historical-biography-and-profile-fields-review' },
    { source: 'specialized-pages/projetos', reason: 'project-content-and-identity-review' },
    { source: 'media', reason: 'rights-alt-decoding-and-storage-review' },
  );
  const find = (collection: string, key: string): IdentityRecord => {
    const record = records.find((item) => item.collection === collection && item.key === key);
    if (!record) throw new Error('Missing baseline record: ' + collection + ':' + key);
    return record;
  };
  const add = (
    collection: string,
    key: string,
    source: string,
    data: Row,
    identityStatus: IdentityStatus,
    blockers: readonly string[],
  ): IdentityRecord => {
    const record: IdentityRecord = {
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
  const mediaPaths = new Set<string>();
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
  const photo = (record: IdentityRecord, field: string, src: unknown, source: string) => {
    const key = typeof src === 'string' ? 'web/public' + src : null;
    if (key === null || !mediaPaths.has(key)) {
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
      const first = image[0];
      const source = post.cover.sourceRoots[0];
      if (image.length !== 1 || !first || source === undefined)
        throw new Error('Unexpected cover structure');
      photo(record, 'cover', first.original, source);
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

  function page<K extends keyof PageBySlug>(slug: K): PageBySlug[K] {
    const matches = specialized.pages.filter((item) => item.slug === slug);
    const match = matches[0];
    if (matches.length !== 1 || !match)
      throw new Error('Missing or duplicate specialized page: ' + slug);
    // Each historical specialized reader supplies the shape associated with its slug.
    return match as { slug: K } & PageBySlug[K];
  }
  const seenPeople = new Set<string>();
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
      identityCollections.map((collection) => [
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
    readyForImport: false as const,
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
