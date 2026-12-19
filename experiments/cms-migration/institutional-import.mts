import { type buildPayloadContract, fingerprint } from './payload-contract.mts';

type PayloadReview = ReturnType<typeof buildPayloadContract>;
type ReviewedRecord = Omit<PayloadReview['records'][number], 'identityStatus' | 'reviewMetadata'>;
type Contract = Pick<
  PayloadReview,
  | 'schemaFingerprint'
  | 'identityFingerprint'
  | 'contractFingerprint'
  | 'unresolved'
  | 'deferred'
  | 'globalBlockers'
> & {
  readyForImport: unknown;
  summary: Pick<PayloadReview['summary'], 'fieldIssues' | 'blocked'>;
  records: readonly ReviewedRecord[];
};
type Collections = Parameters<typeof buildPayloadContract>[1];
type Relation = ReviewedRecord['relations'][number];
type ProposalStatus = 'pending-review' | 'conflict-review';
type IdentityProposal = {
  id: string;
  source: ReviewedRecord['source'];
  sourceFingerprint: string;
  candidateFingerprint: string;
  status: ProposalStatus;
} & (
  | {
      kind: 'media';
      proposedFilename: string | null;
      byteDigest: string;
      bytes: number;
      mime: string | null;
    }
  | { kind: 'proposed-slug' | 'existing-source-slug'; proposedSlug: string | null }
);
type IdentityProposals = {
  readyForImport: unknown;
  summary: { authorized: number };
  contractFingerprint: string;
  identityFingerprint: string;
  proposalFingerprint: string;
  proposals: readonly IdentityProposal[];
};
type LookupField = 'slug' | 'filename';
type Binding = { field: string; many: boolean; targets: string[] };
type ReviewedBlock = NonNullable<ReviewedRecord['body']>['candidates'][number];
type ImportBlock = Pick<ReviewedBlock, 'index' | 'source' | 'fields'> & {
  mediaTarget: string | null;
};
type ImportOperation = {
  id: string;
  collection: string;
  source: ReviewedRecord['source'];
  sourceFingerprint: string;
  candidateFingerprint: string;
  lookup: { field: LookupField; value: string | null };
  fields: ReviewedRecord['candidateFields'];
  bindings: Binding[];
  body: ImportBlock[] | null;
  dependencies: string[];
  media: { sha256: string; bytes: number; mime: string | null } | null;
  pending: string[];
  blockers: string[];
  identityStatus: ProposalStatus;
  state: 'blocked';
};
type ExpectedDraft = {
  id?: unknown;
  collection?: unknown;
  lookup?: { field?: unknown; value?: unknown } | null;
  operationFingerprint?: string | null;
  dataFingerprint?: string | null;
};
type ProjectedDraft = {
  id: unknown;
  lookupValue: unknown;
  status: unknown;
  projectedData: unknown;
};
type ProvenanceRow = {
  id: unknown;
  collection: unknown;
  documentId: unknown;
  operationFingerprint: unknown;
  dataFingerprint: unknown;
};
type ManagedDraftState =
  | 'conflict-ambiguous'
  | 'create-candidate'
  | 'conflict-missing-document'
  | 'conflict-unmanaged'
  | 'conflict-divergent'
  | 'same-candidate';

const copy = <T,>(value: T): T => structuredClone(value);
const idOf = (ref: Pick<Relation, 'collection' | 'key'>): string => ref.collection + ':' + ref.key;
const validId = (value: unknown): boolean =>
  (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) ||
  (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value));

function uniqueMap<Item>(items: readonly Item[], key: (item: Item) => string): Map<string, Item> {
  const map = new Map(items.map((item) => [key(item), item]));
  if (map.size !== items.length) throw new Error('Duplicate import identity');
  return map;
}

// Compile the actual review contract into a dependency-ordered, non-executable batch.
// Proposed identity is not approval. No physical IDs or writable Payload request escape here.
export function compileInstitutionalBatch(
  contract: Contract,
  identities: IdentityProposals,
  collections: Collections,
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
    let body: ImportBlock[] | null = null;
    if (record.body !== null) {
      body = [];
      const field = definition.fields.find((item) => item.name === 'body');
      if (!field || field.type !== 'blocks' || record.body.issues.length)
        throw new Error('Invalid import body');
      for (const [index, block] of record.body.candidates.entries()) {
        if (
          block.index !== index ||
          !field.blocks.some((item) => item.slug === block.fields.blockType) ||
          Object.hasOwn(block.fields, 'media')
        )
          throw new Error('Invalid import block');
        let mediaTarget = null;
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
    let lookup: ImportOperation['lookup'];
    let media: ImportOperation['media'] = null;
    if (collection === 'media') {
      if (proposal.kind !== 'media') throw new Error('Invalid lookup proposal');
      lookup = { field: 'filename', value: proposal.proposedFilename };
      media = { sha256: proposal.byteDigest, bytes: proposal.bytes, mime: proposal.mime };
    } else {
      if (proposal.kind !== 'proposed-slug' && proposal.kind !== 'existing-source-slug')
        throw new Error('Invalid lookup proposal');
      lookup = { field: 'slug', value: proposal.proposedSlug };
      if (Object.hasOwn(fields, 'slug') && fields.slug !== lookup.value)
        throw new Error('Stable identity mismatch');
    }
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
  function visit(id: string) {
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
  expected: ExpectedDraft | null | undefined,
  documents: readonly ProjectedDraft[],
  provenance: readonly ProvenanceRow[],
): ManagedDraftState {
  if (
    !expected ||
    typeof expected.id !== 'string' ||
    typeof expected.collection !== 'string' ||
    !/^[a-f0-9]{64}$/.test(expected.operationFingerprint ?? '') ||
    !/^[a-f0-9]{64}$/.test(expected.dataFingerprint ?? '') ||
    !expected.lookup ||
    (expected.lookup.field !== 'slug' && expected.lookup.field !== 'filename') ||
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
