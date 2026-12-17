import { canonical, fingerprint } from './canonical-fingerprint.mts';
import { describeField, validScalar, reviewBody } from './payload-contract-validation.mts';
import type { ContractField } from './payload-contract-validation.mts';

type Row = Record<string, unknown>;
type Relation = { field: string; collection: string; key: string };
type IdentityRecord = {
  collection: string;
  key: string;
  source: string;
  data: Row;
  identityStatus: string;
  relations: readonly Relation[];
  blockers: readonly string[];
};
type IdentityPlan = {
  readyForImport: boolean;
  summary: { errors: number };
  records: readonly IdentityRecord[];
  unresolved: readonly unknown[];
  deferred: readonly unknown[];
  globalBlockers: readonly string[];
};
type Collection = {
  slug: string;
  fields: readonly ContractField[];
  upload?: { mimeTypes: readonly string[] };
};
type Projection = {
  slug: string;
  blocks?: unknown;
  body?: { review: { blocks?: unknown } };
};
type ManifestEntry = { filename: string; sha256?: string; gitSha?: string };
type GraphReview = {
  issues: readonly unknown[];
  blocked: readonly string[];
};
type Issue = { path: string; code: string };
type ContractRecord = {
  id: string;
  source: string;
  identityStatus: string;
  candidateFields: Row;
  reviewMetadata: Row;
  relations: Relation[];
  body: ReturnType<typeof reviewBody> | null;
  pending: string[];
  blockers: string[];
  fieldIssues: Issue[];
};

// Trusted graph reviewer remains injected by the historical catalog adapter.
// This is review evidence only; no executable import or write authority is produced.
export function buildPayloadContractCore(
  plan: IdentityPlan,
  collections: readonly Collection[],
  pages: { pages: readonly Projection[] },
  posts: { posts: readonly Projection[] },
  manifest: readonly ManifestEntry[],
  reviewIdentityGraph: (records: readonly IdentityRecord[]) => GraphReview,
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
  const issues: (Issue & { id: string })[] = [];
  const records: ContractRecord[] = [];
  for (const record of plan.records) {
    const id = record.collection + ':' + record.key;
    const collection = schema.get(record.collection);
    if (!collection) throw new Error('Unknown collection: ' + record.collection);
    const fieldMap = new Map(collection.fields.map((field) => [field.name, field]));
    const values: Row = {};
    const metadata: Row = {};
    const pending: string[] = [];
    const localIssues: Issue[] = [];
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
    let body: ReturnType<typeof reviewBody> | null = null;
    if (record.collection === 'entries' || record.collection === 'services') {
      const isPage = record.collection === 'services' || record.data.kind === 'page';
      const projection = isPage ? pageByKey.get(record.key) : postByKey.get(record.key);
      if (!projection) throw new Error('Missing editorial projection: ' + id);
      const blocks = isPage ? projection.blocks : projection.body?.review.blocks;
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
