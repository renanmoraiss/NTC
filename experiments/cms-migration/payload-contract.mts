import { createHash } from 'node:crypto';
import { type buildIdentityPlan, reviewIdentityGraph } from './identity-plan.mts';

type RecordData = Record<string, unknown>;
type IdentityPlan = ReturnType<typeof buildIdentityPlan>;
type PlanRecord = IdentityPlan['records'][number];
type Relation = PlanRecord['relations'][number];
type PlanInput = Pick<IdentityPlan, 'unresolved' | 'deferred' | 'globalBlockers'> & {
  readyForImport: unknown;
  summary: { errors: unknown };
  records: readonly PlanRecord[];
};

type FieldProperties = {
  min?: number;
  max?: number;
  minRows?: number;
  maxRows?: number;
  maxLength?: number;
  relationTo?: string;
  hasMany?: boolean;
};
type BlockDefinition = { slug: string; fields: readonly FieldDefinition[] };
type FieldDefinition = FieldProperties & {
  name: string;
  required?: boolean;
  validate?: (value: unknown) => unknown;
} & (
    | { type: 'text' | 'textarea' | 'number' | 'upload' | 'relationship' | 'date' | 'email' }
    | { type: 'select'; options: readonly unknown[] }
    | { type: 'array'; fields: readonly FieldDefinition[] }
    | { type: 'blocks'; blocks: readonly BlockDefinition[] }
  );
type FieldDescription = FieldProperties & {
  name: string;
  type: FieldDefinition['type'];
  required: boolean;
  options?: unknown[];
  fields?: FieldDescription[];
  blocks?: { slug: string; fields: FieldDescription[] }[];
};
type CollectionDefinition = {
  slug: string;
  fields: readonly FieldDefinition[];
  upload?: { mimeTypes?: readonly string[] };
};

type BodyBlock = { source: string; data?: RecordData | null; mediaRef?: unknown };
type PageProjection = { slug: string; blocks?: readonly BodyBlock[] | null };
type PostProjection = {
  slug: string;
  body?: { review: { blocks?: readonly BodyBlock[] | null } } | null;
};
type ManifestItem = { filename: string; sha256?: string; gitSha?: string };
type FieldIssue = {
  path: string;
  code:
    | 'invalid-object'
    | 'unknown-field'
    | 'invalid-array'
    | 'invalid-value'
    | 'required-field-missing'
    | 'block-limit'
    | 'unknown-block'
    | 'unresolved-body-media'
    | 'unexpected-media-id'
    | 'unexpected-media-reference'
    | 'invalid-field-value'
    | 'unexpected-review-field'
    | 'unproven-rights'
    | 'schema-relation-mismatch'
    | 'schema-cardinality-mismatch';
};
type BodyCandidate = { index: number; source: string; fields: RecordData; relations: Relation[] };
type BodyReview = { candidates: BodyCandidate[]; issues: FieldIssue[] };
type CandidateRecord = {
  id: string;
  source: PlanRecord['source'];
  identityStatus: PlanRecord['identityStatus'];
  candidateFields: RecordData;
  reviewMetadata: RecordData;
  relations: Relation[];
  body: BodyReview | null;
  pending: string[];
  blockers: string[];
  fieldIssues: FieldIssue[];
};

const plain = (value: unknown): value is RecordData =>
  value !== null &&
  typeof value === 'object' &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
function canonical(value: RecordData): RecordData;
function canonical(value: unknown): unknown;
function canonical(value: unknown): unknown {
  return Array.isArray(value)
    ? value.map(canonical)
    : plain(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
}
export const fingerprint = (value: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');

function describeField(field: FieldDefinition): FieldDescription {
  const result: FieldDescription = {
    name: field.name,
    type: field.type,
    required: !!field.required,
  };
  for (const name of [
    'min',
    'max',
    'minRows',
    'maxRows',
    'maxLength',
    'relationTo',
    'hasMany',
  ] as const) {
    if (field[name] !== undefined) Object.assign(result, { [name]: field[name] });
  }
  if ('options' in field && field.options) result.options = [...field.options];
  if ('fields' in field && field.fields) result.fields = field.fields.map(describeField);
  if ('blocks' in field && field.blocks)
    result.blocks = field.blocks.map((block) => ({
      slug: block.slug,
      fields: block.fields.map(describeField),
    }));
  return result;
}

function validScalar(field: FieldDefinition, value: unknown): boolean {
  if (field.type === 'text' || field.type === 'textarea') {
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      (field.maxLength !== undefined && value.length > field.maxLength)
    )
      return false;
  } else if (field.type === 'select') {
    if (!field.options.includes(value)) return false;
  } else if (field.type === 'number') {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      (field.min !== undefined && value < field.min) ||
      (field.max !== undefined && value > field.max)
    )
      return false;
  } else return false;
  return !field.validate || field.validate(value) === true;
}

function validateNested(
  fields: readonly FieldDefinition[],
  value: unknown,
  path: string,
  issues: FieldIssue[],
  skip: readonly string[] = [],
) {
  if (!plain(value)) {
    issues.push({ path, code: 'invalid-object' });
    return;
  }
  const byName = new Map(fields.map((field) => [field.name, field]));
  for (const [name, item] of Object.entries(value)) {
    if (skip.includes(name)) continue;
    const field = byName.get(name);
    const location = path + '/' + name;
    if (!field) issues.push({ path: location, code: 'unknown-field' });
    else if (field.type === 'array') {
      if (
        !Array.isArray(item) ||
        item.length < (field.minRows ?? 0) ||
        item.length > (field.maxRows ?? Infinity)
      ) {
        issues.push({ path: location, code: 'invalid-array' });
      } else {
        item.forEach((row, i) => validateNested(field.fields, row, location + '/' + i, issues));
      }
    } else if (!validScalar(field, item)) issues.push({ path: location, code: 'invalid-value' });
  }
  for (const field of fields) {
    if (field.required && !skip.includes(field.name) && !Object.hasOwn(value, field.name))
      issues.push({ path: path + '/' + field.name, code: 'required-field-missing' });
  }
}

export function reviewBody(
  field: FieldDefinition | undefined,
  blocks: readonly BodyBlock[],
  mediaKeys: ReadonlySet<string>,
): BodyReview {
  const issues: FieldIssue[] = [];
  const candidates: BodyCandidate[] = [];
  if (!field || field.type !== 'blocks' || !Array.isArray(blocks))
    throw new Error('Invalid body contract');
  if (blocks.length > (field.maxRows ?? Infinity))
    issues.push({ path: 'body', code: 'block-limit' });
  blocks.forEach((block: BodyBlock, index) => {
    const path = 'body/' + index;
    const value = block.data;
    const definition = field.blocks.find((item) => item.slug === value?.blockType);
    if (!definition || !plain(value)) {
      issues.push({ path, code: 'unknown-block' });
      return;
    }
    const start = issues.length;
    const relations: Relation[] = [];
    if (value.blockType === 'image') {
      const target = typeof block.mediaRef === 'string' ? 'web/public' + block.mediaRef : null;
      if (target === null || !mediaKeys.has(target))
        issues.push({ path, code: 'unresolved-body-media' });
      else relations.push({ field: 'media', collection: 'media', key: target });
      if (Object.hasOwn(value, 'media')) issues.push({ path, code: 'unexpected-media-id' });
    } else if (block.mediaRef) issues.push({ path, code: 'unexpected-media-reference' });
    validateNested(
      definition.fields,
      value,
      path,
      issues,
      value.blockType === 'image' ? ['blockType', 'media'] : ['blockType'],
    );
    if (issues.length === start)
      candidates.push({ index, source: block.source, fields: canonical(value), relations });
  });
  return { candidates, issues };
}

export function buildPayloadContract(
  plan: PlanInput,
  collections: readonly CollectionDefinition[],
  pages: { pages: readonly PageProjection[] },
  posts: { posts: readonly PostProjection[] },
  manifest: readonly ManifestItem[],
) {
  if (plan.readyForImport !== false || plan.summary.errors !== 0)
    throw new Error('Invalid identity plan');
  const graph = reviewIdentityGraph(plan.records);
  if (graph.issues.length || graph.blocked.length !== plan.records.length)
    throw new Error('Identity review must remain blocked');
  const schema = new Map(collections.map((collection) => [collection.slug, collection]));
  if (schema.size !== 10 || collections.length !== 10)
    throw new Error('Content collection contract changed');
  const schemaDescription = collections.map((collection) => ({
    slug: collection.slug,
    fields: collection.fields.map(describeField),
    mimeTypes: collection.upload?.mimeTypes ?? null,
  }));
  const mediaKeys = new Set(
    plan.records.filter((record) => record.collection === 'media').map((record) => record.key),
  );
  const byManifest = new Map(manifest.map((item) => [item.filename, item]));
  if (byManifest.size !== manifest.length) throw new Error('Duplicate manifest entry');
  const pageByKey = new Map(pages.pages.map((page) => [page.slug, page]));
  const postByKey = new Map(posts.posts.map((post) => [post.slug, post]));
  if (pageByKey.size !== pages.pages.length || postByKey.size !== posts.posts.length)
    throw new Error('Duplicate editorial projection');
  const issues: (FieldIssue & { id: string })[] = [];
  const records: CandidateRecord[] = [];
  for (const record of plan.records) {
    const id = record.collection + ':' + record.key;
    const collection = schema.get(record.collection);
    if (!collection) throw new Error('Unknown collection: ' + record.collection);
    const fieldMap = new Map(collection.fields.map((field) => [field.name, field]));
    const values: RecordData = {};
    const metadata: RecordData = {};
    const pending: string[] = [];
    const localIssues: FieldIssue[] = [];
    const put = (name: string, value: unknown) => {
      const field = fieldMap.get(name);
      if (!field || !validScalar(field, value)) {
        localIssues.push({ path: name, code: 'invalid-field-value' });
      } else values[name] = value;
    };
    for (const [name, value] of Object.entries(record.data)) {
      const field = fieldMap.get(name);
      // These properties are evidence, not writable Payload fields.
      if (
        (record.collection === 'media' && ['sha256', 'mime'].includes(name)) ||
        (record.collection === 'partners' && name === 'sourceCategory') ||
        (record.collection === 'publications' && ['authors', 'citationSource'].includes(name)) ||
        (record.collection === 'projects' && name === 'sourceRoot')
      ) {
        metadata[name] = canonical(value);
      } else if (
        ['owner', 'slug', 'publicEmail', 'body'].includes(name) ||
        !field ||
        ['upload', 'relationship', 'blocks'].includes(field.type)
      ) {
        localIssues.push({ path: name, code: 'unexpected-review-field' });
      } else if (record.collection === 'media' && name === 'rights' && value !== 'unverified') {
        localIssues.push({ path: name, code: 'unproven-rights' });
      } else put(name, value);
    }
    if (fieldMap.has('slug')) {
      if (record.identityStatus === 'stable-source') put('slug', record.key);
      else pending.push('slug');
    }
    if (record.collection === 'media') {
      const original = byManifest.get(record.key);
      if (!original) throw new Error('Media source missing from manifest');
      put('sourceDigest', original.sha256 ?? original.gitSha);
      pending.push('upload-bytes', 'rights-authorization', 'decode-and-storage');
    }
    const relations = record.relations.map((relation) => ({ ...relation }));
    for (const relation of relations) {
      const field = fieldMap.get(relation.field);
      if (
        !field ||
        !['relationship', 'upload'].includes(field.type) ||
        field.relationTo !== relation.collection
      )
        localIssues.push({ path: relation.field, code: 'schema-relation-mismatch' });
      else if (!field.hasMany && relations.filter((ref) => ref.field === relation.field).length > 1)
        localIssues.push({ path: relation.field, code: 'schema-cardinality-mismatch' });
    }
    let body: BodyReview | null = null;
    if (record.collection === 'entries' || record.collection === 'services') {
      const isPage = record.collection === 'services' || record.data.kind === 'page';
      const page = isPage ? pageByKey.get(record.key) : undefined;
      const post = isPage ? undefined : postByKey.get(record.key);
      if (!page && !post) throw new Error('Missing editorial projection: ' + id);
      const blocks = page ? page.blocks : post?.body?.review.blocks;
      if (Array.isArray(blocks)) {
        body = reviewBody(fieldMap.get('body'), blocks, mediaKeys);
        localIssues.push(...body.issues);
      } else pending.push('body-projection');
      pending.push('body-equivalence-and-placement');
      if (record.collection === 'services') pending.push('service-vs-page-content-boundary');
      if (!isPage) pending.push('publication-date-and-summary');
    }
    for (const field of collection.fields) {
      if (
        field.required &&
        !Object.hasOwn(values, field.name) &&
        !relations.some((relation) => relation.field === field.name)
      )
        pending.push(field.name);
    }
    issues.push(...localIssues.map((issue) => ({ id, ...issue })));
    records.push({
      id,
      source: record.source,
      identityStatus: record.identityStatus,
      candidateFields: values,
      reviewMetadata: metadata,
      relations,
      body,
      pending: [...new Set(pending)].sort(),
      blockers: [...record.blockers, 'not-authorized-for-write'],
      fieldIssues: localIssues,
    });
  }
  return {
    readyForImport: false as const,
    schemaFingerprint: fingerprint(schemaDescription),
    identityFingerprint: fingerprint(plan),
    contractFingerprint: fingerprint(records),
    summary: {
      records: records.length,
      collections: schema.size,
      fieldIssues: issues.length,
      recordsWithFieldIssues: records.filter((record) => record.fieldIssues.length).length,
      recordsWithPendingFields: records.filter((record) => record.pending.length).length,
      symbolicRelations: records.reduce((sum, record) => sum + record.relations.length, 0),
      bodyBlocks: records.reduce((sum, record) => sum + (record.body?.candidates.length ?? 0), 0),
      blocked: records.length,
    },
    records,
    issues,
    unresolved: plan.unresolved,
    deferred: plan.deferred,
    globalBlockers: [
      ...plan.globalBlockers,
      'candidate-fields-only',
      'persistent-provenance-review',
    ],
  };
}
