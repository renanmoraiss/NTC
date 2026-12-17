import { fingerprint } from './canonical-fingerprint.mts';

type Row = Record<string, unknown>;
type Relation = { field: string; collection: string; key: string };
type Block = { index: number; source: string; fields: Row; relations: readonly Relation[] };
type ReviewRecord = {
  id: string;
  source: string;
  candidateFields: Row;
  relations: readonly Relation[];
  body: { issues: readonly unknown[]; candidates: readonly Block[] } | null;
  pending: readonly string[];
  blockers: readonly string[];
  fieldIssues: readonly unknown[];
};
type Contract = {
  readyForImport: boolean;
  summary: { fieldIssues: number; blocked: number };
  schemaFingerprint: string;
  identityFingerprint: string;
  contractFingerprint: string;
  records: readonly ReviewRecord[];
  unresolved: readonly unknown[];
  deferred: readonly unknown[];
  globalBlockers: readonly string[];
};
type Proposal = {
  id: string;
  source: string;
  sourceFingerprint: string;
  candidateFingerprint: string;
  status: string;
  kind: string;
  proposedFilename?: string | null;
  proposedSlug?: string | null;
  byteDigest?: string;
  bytes?: number;
  mime?: string;
};
type Identities = {
  readyForImport: boolean;
  summary: { authorized: number };
  contractFingerprint: string;
  identityFingerprint: string;
  proposalFingerprint: string;
  proposals: readonly Proposal[];
};
type Field = {
  name: string;
  type: string;
  relationTo?: string;
  hasMany?: boolean;
  blocks?: readonly { slug: string }[];
};
type Definition = { slug: string; fields: readonly Field[] };
type Binding = { field: string; many: boolean; targets: string[] };
type CompiledBlock = { index: number; source: string; fields: Row; mediaTarget: string | null };
type Lookup = { field: string; value: unknown };
type Expected = {
  id: string;
  collection: string;
  operationFingerprint: string;
  dataFingerprint: string;
  lookup: Lookup;
};
type Document = { id: unknown; lookupValue: unknown; status: unknown; projectedData: unknown };
type Provenance = {
  id: unknown;
  collection: unknown;
  documentId: unknown;
  operationFingerprint: unknown;
  dataFingerprint: unknown;
};
export type ImportOperation = {
  id: string;
  collection: string;
  source: string;
  sourceFingerprint: string;
  candidateFingerprint: string;
  lookup: { field: 'slug' | 'filename'; value: string | null };
  fields: Row;
  bindings: Binding[];
  body: CompiledBlock[] | null;
  dependencies: string[];
  media: { sha256: string; bytes: number; mime: string } | null;
  pending: readonly string[];
  blockers: readonly string[];
  identityStatus: string;
  state: 'blocked';
};

const copy = <T,>(value: T): T => structuredClone(value);
const idOf = (ref: Relation) => ref.collection + ':' + ref.key;
const validId = (value: unknown) =>
  (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ||
  (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value));

function uniqueMap<T>(items: readonly T[], key: (item: T) => string): Map<string, T> {
  const map = new Map(items.map((item) => [key(item), item]));
  if (map.size !== items.length) throw new Error('Duplicate import identity');
  return map;
}

// Compile the actual review contract into a dependency-ordered, non-executable batch.
// Proposed identity is not approval. No physical IDs or writable Payload request escape here.
export function compileInstitutionalBatch(
  contract: Contract,
  identities: Identities,
  collections: readonly Definition[],
) {
  if (
    contract.readyForImport !== false ||
    contract.summary.fieldIssues !== 0 ||
    contract.summary.blocked !== contract.records.length ||
    contract.contractFingerprint !== fingerprint(contract.records) ||
    identities.readyForImport !== false ||
    identities.summary.authorized !== 0 ||
    identities.contractFingerprint !== contract.contractFingerprint ||
    identities.identityFingerprint !== contract.identityFingerprint ||
    identities.proposalFingerprint !== fingerprint(identities.proposals)
  )
    throw new Error('Invalid blocked import review');
  const records = uniqueMap(contract.records, (record) => record.id);
  const proposals = uniqueMap(identities.proposals, (proposal) => proposal.id);
  const schema = uniqueMap(collections, (collection) => collection.slug);
  if (proposals.size !== records.size || schema.size !== 10)
    throw new Error('Incomplete import review');
  const operations = new Map<string, ImportOperation>();
  for (const record of records.values()) {
    const collection = record.id.split(':')[0] ?? '';
    const definition = schema.get(collection);
    const proposal = proposals.get(record.id);
    if (
      !definition ||
      !proposal ||
      proposal.candidateFingerprint !== fingerprint(record) ||
      proposal.source !== record.source ||
      !['pending-review', 'conflict-review'].includes(proposal.status) ||
      record.fieldIssues.length ||
      !record.blockers.includes('not-authorized-for-write')
    )
      throw new Error('Candidate and identity mismatch');
    const fields = copy(record.candidateFields);
    for (const key of Object.keys(fields)) {
      const field = definition.fields.find((item) => item.name === key);
      if (
        !field ||
        ['owner', 'publicEmail', 'id', '_status'].includes(key) ||
        !['text', 'textarea', 'number', 'select'].includes(field.type)
      )
        throw new Error('Unexpected scalar import field');
    }
    const bindings: Binding[] = [];
    const used = new Map<string, Binding>();
    for (const relation of record.relations) {
      const field = definition.fields.find((item) => item.name === relation.field);
      const target = idOf(relation);
      if (
        !field ||
        !['relationship', 'upload'].includes(field.type) ||
        field.name === 'owner' ||
        field.relationTo !== relation.collection ||
        !records.has(target) ||
        Object.hasOwn(fields, field.name)
      )
        throw new Error('Invalid import relation');
      let binding = used.get(field.name);
      if (!binding) {
        binding = { field: field.name, many: field.hasMany === true, targets: [] };
        used.set(field.name, binding);
        bindings.push(binding);
      }
      if (binding.targets.includes(target) || (!binding.many && binding.targets.length))
        throw new Error('Invalid import relation cardinality');
      binding.targets.push(target);
    }
    const body: CompiledBlock[] | null = record.body === null ? null : [];
    if (body && record.body) {
      const field = definition.fields.find((item) => item.name === 'body');
      if (!field || field.type !== 'blocks' || record.body.issues.length)
        throw new Error('Invalid import body');
      for (const [index, block] of record.body.candidates.entries()) {
        if (
          block.index !== index ||
          !field.blocks?.some((item) => item.slug === block.fields.blockType) ||
          Object.hasOwn(block.fields, 'media')
        )
          throw new Error('Invalid import block');
        let mediaTarget: string | null = null;
        if (block.fields.blockType === 'image') {
          const [ref] = block.relations;
          if (
            block.relations.length !== 1 ||
            !ref ||
            ref.field !== 'media' ||
            ref.collection !== 'media' ||
            !records.has(idOf(ref))
          )
            throw new Error('Invalid nested media relation');
          mediaTarget = idOf(ref);
        } else if (block.relations.length) throw new Error('Unexpected nested relation');
        body.push({ index, source: block.source, fields: copy(block.fields), mediaTarget });
      }
    }
    const dependencies = [
      ...new Set([
        ...bindings.flatMap((binding) => binding.targets),
        ...(body ?? []).flatMap((block) => (block.mediaTarget ? [block.mediaTarget] : [])),
      ]),
    ].sort();
    const value = collection === 'media' ? proposal.proposedFilename : proposal.proposedSlug;
    if (
      (value !== null && (typeof value !== 'string' || !value || value.length > 600)) ||
      (collection === 'media' && proposal.kind !== 'media') ||
      (collection !== 'media' && !['proposed-slug', 'existing-source-slug'].includes(proposal.kind))
    )
      throw new Error('Invalid lookup proposal');
    const lookup: ImportOperation['lookup'] = {
      field: collection === 'media' ? 'filename' : 'slug',
      value,
    };
    let media: ImportOperation['media'] = null;
    if (collection === 'media') {
      const { byteDigest, bytes, mime } = proposal;
      if (
        typeof byteDigest !== 'string' ||
        !/^[a-f0-9]{64}$/.test(byteDigest) ||
        typeof bytes !== 'number' ||
        !Number.isSafeInteger(bytes) ||
        bytes < 1 ||
        typeof mime !== 'string' ||
        !mime
      )
        throw new Error('Invalid media proposal evidence');
      media = { sha256: byteDigest, bytes, mime };
    }
    if (collection !== 'media' && Object.hasOwn(fields, 'slug') && fields.slug !== lookup.value)
      throw new Error('Stable identity mismatch');
    operations.set(record.id, {
      id: record.id,
      collection,
      source: record.source,
      sourceFingerprint: proposal.sourceFingerprint,
      candidateFingerprint: proposal.candidateFingerprint,
      lookup,
      fields,
      bindings,
      body,
      dependencies,
      media,
      pending: copy(record.pending),
      blockers: copy(record.blockers),
      identityStatus: proposal.status,
      state: 'blocked',
    });
  }
  const active = new Set<string>();
  const visited = new Set<string>();
  const ordered: ImportOperation[] = [];
  function visit(id: string): void {
    if (visited.has(id)) return;
    if (active.has(id)) throw new Error('Import dependency cycle');
    active.add(id);
    const operation = operations.get(id);
    if (!operation) throw new Error('Missing import dependency');
    for (const target of operation.dependencies) visit(target);
    active.delete(id);
    visited.add(id);
    ordered.push(operation);
  }
  for (const id of [...operations.keys()].sort()) visit(id);
  const batch = {
    schemaVersion: 1 as const,
    readyForImport: false as const,
    schemaFingerprint: contract.schemaFingerprint,
    contractFingerprint: contract.contractFingerprint,
    proposalFingerprint: identities.proposalFingerprint,
    operations: ordered,
    unresolved: copy(contract.unresolved),
    deferred: copy(contract.deferred),
    globalBlockers: copy(contract.globalBlockers),
  };
  return {
    ...batch,
    batchFingerprint: fingerprint(batch),
    summary: {
      records: ordered.length,
      topLevelRelations: ordered.reduce(
        (count, item) =>
          count + item.bindings.reduce((sum, binding) => sum + binding.targets.length, 0),
        0,
      ),
      nestedMediaRelations: ordered.reduce(
        (count, item) => count + (item.body ?? []).filter((block) => block.mediaTarget).length,
        0,
      ),
      blocked: ordered.length,
      authorized: 0 as const,
    },
  };
}

// Read-only classifier for future importer transactions. The provenance row must come from
// trusted durable storage, not a matching slug, an editor field, or a claimed flag in input.
// projectedData is a normalized snapshot of all managed fields, including relationships.
// This classifier does not grant permission, write, or resolve missing provenance.
export function classifyManagedDraft(
  expected: Expected,
  documents: readonly Document[],
  provenance: readonly Provenance[],
) {
  if (
    !expected ||
    typeof expected.id !== 'string' ||
    typeof expected.collection !== 'string' ||
    !/^[a-f0-9]{64}$/.test(expected.operationFingerprint ?? '') ||
    !/^[a-f0-9]{64}$/.test(expected.dataFingerprint ?? '') ||
    !expected.lookup ||
    !['slug', 'filename'].includes(expected.lookup.field) ||
    typeof expected.lookup.value !== 'string' ||
    !expected.lookup.value ||
    !Array.isArray(documents) ||
    !Array.isArray(provenance)
  )
    throw new Error('Invalid managed draft evidence');
  if (documents.length > 1 || provenance.length > 1) return 'conflict-ambiguous';
  const [doc] = documents;
  const [row] = provenance;
  if (!doc && !row) return 'create-candidate';
  if (!doc) return 'conflict-missing-document';
  if (!row) return 'conflict-unmanaged';
  if (
    !validId(doc.id) ||
    row.documentId !== doc.id ||
    row.id !== expected.id ||
    row.collection !== expected.collection ||
    row.operationFingerprint !== expected.operationFingerprint ||
    row.dataFingerprint !== expected.dataFingerprint ||
    doc.lookupValue !== expected.lookup.value ||
    doc.status !== 'draft' ||
    fingerprint(doc.projectedData) !== expected.dataFingerprint
  )
    return 'conflict-divergent';
  return 'same-candidate';
}
