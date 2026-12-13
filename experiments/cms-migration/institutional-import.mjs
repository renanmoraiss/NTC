import { fingerprint } from './payload-contract.mjs';

const copy = (value) => structuredClone(value);
const idOf = (ref) => ref.collection + ':' + ref.key;
const validId = (value) =>
  (Number.isSafeInteger(value) && value > 0) ||
  (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value));

function uniqueMap(items, key) {
  const map = new Map(items.map((item) => [key(item), item]));
  if (map.size !== items.length) throw new Error('Duplicate import identity');
  return map;
}

// Compile the actual review contract into a dependency-ordered, non-executable batch.
// Proposed identity is not approval. No physical IDs or writable Payload request escape here.
export function compileInstitutionalBatch(contract, identities, collections) {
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
  const operations = new Map();
  for (const record of records.values()) {
    const collection = record.id.split(':')[0];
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
    const bindings = [];
    const used = new Map();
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
    const body = record.body === null ? null : [];
    if (body) {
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
    const lookup =
      collection === 'media'
        ? { field: 'filename', value: proposal.proposedFilename }
        : { field: 'slug', value: proposal.proposedSlug };
    if (
      (collection === 'media' && proposal.kind !== 'media') ||
      (collection !== 'media' && !['proposed-slug', 'existing-source-slug'].includes(proposal.kind))
    )
      throw new Error('Invalid lookup proposal');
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
      media:
        collection === 'media'
          ? { sha256: proposal.byteDigest, bytes: proposal.bytes, mime: proposal.mime }
          : null,
      pending: copy(record.pending),
      blockers: copy(record.blockers),
      identityStatus: proposal.status,
      state: 'blocked',
    });
  }
  const active = new Set();
  const visited = new Set();
  const ordered = [];
  function visit(id) {
    if (visited.has(id)) return;
    if (active.has(id)) throw new Error('Import dependency cycle');
    active.add(id);
    const operation = operations.get(id);
    for (const target of operation.dependencies) visit(target);
    active.delete(id);
    visited.add(id);
    ordered.push(operation);
  }
  for (const id of [...operations.keys()].sort()) visit(id);
  const batch = {
    schemaVersion: 1,
    readyForImport: false,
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
      authorized: 0,
    },
  };
}

// Read-only classifier for future importer transactions. The provenance row must come from
// trusted durable storage, not a matching slug, an editor field, or a claimed flag in input.
// projectedData is a normalized snapshot of all managed fields, including relationships.
// This classifier does not grant permission, write, or resolve missing provenance.
export function classifyManagedDraft(expected, documents, provenance) {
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
