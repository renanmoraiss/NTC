import { compileInstitutionalBatch, classifyManagedDraft } from './institutional-import.mjs';
import { fingerprint } from './payload-contract.mts';
import { projectPersistedDocument } from './persisted-projection.mts';

const fail = () => {
  throw new Error('Invalid relation resolution evidence');
};
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;
const physicalKey = (collection, id) => `${collection}:${id}`;

// A new review fingerprint domain, not the historical two-record PoC fingerprint.
// Future trusted writer/reader must agree on this contract before using it.
export function relationOperationFingerprint(batch, operation) {
  return fingerprint({
    domain: 'ntc-cms-relation-review-v1',
    batchFingerprint: batch.batchFingerprint,
    operation,
  });
}

// Read-only. All arguments must originate from trusted local code, including independent
// expectedData and forward/reverse provenance snapshots from the same database snapshot.
// This function does not establish that trust or acquire a database snapshot itself.
export function resolveInstitutionalRelations(
  contract,
  identities,
  definitions,
  operationId,
  evidence,
) {
  const batch = compileInstitutionalBatch(contract, identities, definitions);
  const operations = new Map(batch.operations.map((item) => [item.id, item]));
  const operation = operations.get(operationId);
  if (!operation || !Array.isArray(evidence)) fail();
  const targets = new Set(operation.dependencies);
  const resolved = new Map();
  const physical = new Set();
  const rowIds = new Set();
  for (const item of evidence) {
    if (!item || !targets.has(item.logicalKey) || resolved.has(item.logicalKey)) fail();
    const target = operations.get(item.logicalKey);
    const { documents, forwardRows, reverseRows, expectedData } = item;
    if (
      !target ||
      !expectedData ||
      ![documents, forwardRows, reverseRows].every(
        (rows) => Array.isArray(rows) && rows.length === 1 && rows[0],
      )
    )
      fail();
    const [document] = documents;
    const [forward] = forwardRows;
    const [reverse] = reverseRows;
    for (const [field, value] of Object.entries(target.fields)) {
      if (
        !Object.hasOwn(expectedData, field) ||
        fingerprint(expectedData[field]) !== fingerprint(value)
      )
        fail();
    }
    if (
      target.media &&
      (expectedData.filesize !== target.media.bytes || expectedData.mimeType !== target.media.mime)
    )
      fail();
    const projected = projectPersistedDocument(target.collection, document, definitions);
    const key = physicalKey(target.collection, projected.id);
    const operationFingerprint = relationOperationFingerprint(batch, target);
    const dataFingerprint = fingerprint(expectedData);
    const expected = {
      id: target.id,
      collection: target.collection,
      lookup: target.lookup,
      operationFingerprint,
      dataFingerprint,
    };
    for (const row of [forward, reverse]) {
      if (
        !positiveId(row.id) ||
        row.logicalKey !== target.id ||
        row.physicalKey !== key ||
        row.contentCollection !== target.collection ||
        row.documentId !== projected.id ||
        row.operationFingerprint !== operationFingerprint ||
        row.dataFingerprint !== dataFingerprint
      )
        fail();
    }
    if (forward.id !== reverse.id || physical.has(key) || rowIds.has(forward.id)) fail();
    if (
      classifyManagedDraft(
        expected,
        [projected],
        [
          {
            id: forward.logicalKey,
            collection: forward.contentCollection,
            documentId: forward.documentId,
            operationFingerprint: forward.operationFingerprint,
            dataFingerprint: forward.dataFingerprint,
          },
        ],
      ) !== 'same-candidate'
    )
      fail();
    physical.add(key);
    rowIds.add(forward.id);
    resolved.set(target.id, projected.id);
  }
  const missing = operation.dependencies.filter((id) => !resolved.has(id));
  // No partially resolved plan and no writable Payload data object.
  const complete = missing.length === 0;
  return {
    operationId,
    batchFingerprint: batch.batchFingerprint,
    readyForImport: false,
    authorized: 0,
    state: complete ? 'relations-resolved-for-review' : 'blocked-missing-evidence',
    missing,
    bindings: complete
      ? operation.bindings.map((binding) => ({
          field: binding.field,
          many: binding.many,
          targets: binding.targets.map((logicalKey) => ({
            logicalKey,
            documentId: resolved.get(logicalKey),
          })),
        }))
      : [],
    nestedMedia: complete
      ? (operation.body ?? [])
          .filter((block) => block.mediaTarget)
          .map((block) => ({
            index: block.index,
            logicalKey: block.mediaTarget,
            documentId: resolved.get(block.mediaTarget),
          }))
      : [],
  };
}
