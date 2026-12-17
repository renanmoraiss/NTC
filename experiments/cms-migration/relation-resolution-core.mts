import { fingerprint, isPlainObject } from './canonical-fingerprint.mts';

type Row = Record<string, unknown>;
type Operation = {
  id: string;
  collection: string;
  lookup: { field: string; value: unknown };
  fields: Row;
  dependencies: readonly string[];
  bindings: readonly { field: string; many: boolean; targets: readonly string[] }[];
  body: readonly { index: number; mediaTarget: string | null }[] | null;
  media: { bytes: number; mime: string } | null;
};
type Batch = { batchFingerprint: string; operations: readonly Operation[] };
type Projected = { id: number; status: string; lookupValue: string; projectedData: unknown };
type Expected = { id: string; collection: string; lookup: Operation['lookup']; operationFingerprint: string; dataFingerprint: string };
type Provenance = { id: string; collection: string; documentId: number; operationFingerprint: string; dataFingerprint: string };
type Services = {
  project(collection: string, document: unknown): Projected;
  classify(expected: Expected, documents: Projected[], provenance: Provenance[]): string;
};

function fail(): never {
  throw new Error('Invalid relation resolution evidence');
}
const positiveId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

function singleRow(value: unknown): Row {
  if (!Array.isArray(value) || value.length !== 1 || !isPlainObject(value[0])) fail();
  return value[0];
}

// Preserve the review fingerprint domain and canonical payload.
export function relationOperationFingerprint(batch: Pick<Batch, 'batchFingerprint'>, operation: unknown): string {
  return fingerprint({ domain: 'ntc-cms-relation-review-v1', batchFingerprint: batch.batchFingerprint, operation });
}

// Read-only. The batch and services must come from trusted local code. Evidence must
// come from one consistent snapshot; this function does not establish that trust.
export function resolveReviewedRelations(batch: Batch, operationId: string, evidence: unknown, services: Services) {
  const operations = new Map(batch.operations.map(item => [item.id, item]));
  const operation = operations.get(operationId);
  if (!operation || operations.size !== batch.operations.length || !Array.isArray(evidence)) fail();
  const targets = new Set(operation.dependencies);
  const resolved = new Map<string, number>();
  const physical = new Set<string>();
  const rowIds = new Set<number>();
  for (const item of evidence as unknown[]) {
    if (!isPlainObject(item) || typeof item.logicalKey !== 'string' || !targets.has(item.logicalKey) || resolved.has(item.logicalKey)) fail();
    const target = operations.get(item.logicalKey);
    const { documents, forwardRows, reverseRows, expectedData } = item;
    if (!target || !isPlainObject(expectedData)) fail();
    const document = singleRow(documents);
    const forward = singleRow(forwardRows);
    const reverse = singleRow(reverseRows);
    for (const [field, value] of Object.entries(target.fields)) {
      if (!Object.hasOwn(expectedData, field) || fingerprint(expectedData[field]) !== fingerprint(value)) fail();
    }
    if (target.media && (expectedData.filesize !== target.media.bytes || expectedData.mimeType !== target.media.mime)) fail();
    const projected = services.project(target.collection, document);
    if (!positiveId(projected.id)) fail();
    const key = `${target.collection}:${projected.id}`;
    const operationFingerprint = relationOperationFingerprint(batch, target);
    const dataFingerprint = fingerprint(expectedData);
    const expected = { id: target.id, collection: target.collection, lookup: target.lookup, operationFingerprint, dataFingerprint };
    for (const row of [forward, reverse]) {
      if (!positiveId(row.id) || row.logicalKey !== target.id || row.physicalKey !== key || row.contentCollection !== target.collection || row.documentId !== projected.id || row.operationFingerprint !== operationFingerprint || row.dataFingerprint !== dataFingerprint) fail();
    }
    if (!positiveId(forward.id) || forward.id !== reverse.id || physical.has(key) || rowIds.has(forward.id)) fail();
    if (services.classify(expected, [projected], [{ id: target.id, collection: target.collection, documentId: projected.id, operationFingerprint, dataFingerprint }]) !== 'same-candidate') fail();
    physical.add(key);
    rowIds.add(forward.id);
    resolved.set(target.id, projected.id);
  }
  const missing = operation.dependencies.filter(id => !resolved.has(id));
  const complete = missing.length === 0;
  function resolvedId(logicalKey: string): number {
    const documentId = resolved.get(logicalKey);
    if (documentId === undefined) fail();
    return documentId;
  }
  // No partially resolved plan or writable Payload data object escapes.
  return {
    operationId,
    batchFingerprint: batch.batchFingerprint,
    readyForImport: false as const,
    authorized: 0 as const,
    state: complete ? 'relations-resolved-for-review' as const : 'blocked-missing-evidence' as const,
    missing,
    bindings: complete ? operation.bindings.map(binding => ({ field: binding.field, many: binding.many, targets: binding.targets.map(logicalKey => ({ logicalKey, documentId: resolvedId(logicalKey) })) })) : [],
    nestedMedia: complete ? (operation.body ?? []).flatMap(block => block.mediaTarget ? [{ index: block.index, logicalKey: block.mediaTarget, documentId: resolvedId(block.mediaTarget) }] : []) : [],
  };
}
