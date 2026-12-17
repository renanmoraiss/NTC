import { validReferenceId } from './native-draft-structure-contract.mts';

type Row = Record<string, unknown>;
type Collection = 'categories' | 'media';
type DependencyRecord = Row & { collection: Collection; id: string };
type Document = Row & { id: number; owner: number };
type Dependency = { reviewedRecord: DependencyRecord; expectedDocument: Document };
type DenialReason = 'invalid-dependency-expectation' | 'resolved-document-divergence';
type Expectation =
  | { classification: 'blocked'; reason: DenialReason; authorized: false }
  | {
      classification: 'expectation-prepared';
      reviewedRecord: Row;
      expectedDocument: Document;
      intended: Row;
      dependencies: Dependency[];
      logicalKeys: string[];
      physicalKeys: string[];
      authorized: false;
    };

const plain = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const hex = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const targetValid = (key: unknown, collection: Collection): key is string =>
  typeof key === 'string' &&
  key.startsWith(collection + ':') &&
  key.length > collection.length + 1 &&
  key.length <= 600 &&
  !/[\u0000-\u001f\u007f]/u.test(key);

function dependencyRecord(value: unknown): value is DependencyRecord {
  return (
    plain(value) &&
    (value.collection === 'categories' || value.collection === 'media') &&
    targetValid(value.id, value.collection) &&
    hex(value.sourceFingerprint) &&
    hex(value.candidateFingerprint)
  );
}

function document(value: unknown): value is Document {
  return plain(value) && validReferenceId(value.id) && validReferenceId(value.owner);
}

const denied = (reason: DenialReason): Expectation => ({
  classification: 'blocked',
  reason,
  authorized: false,
});
const invalid = () => denied('invalid-dependency-expectation');

// Reconstruct relations from the independent review mapping. The caller still
// compares the complete semantic documents and verifies persisted evidence.
export function prepareDependencyExpectation(input: unknown): Expectation {
  if (!plain(input)) return invalid();
  const { reviewedRecord, expectedDocument, dependencies } = input;
  if (
    !plain(reviewedRecord) ||
    reviewedRecord.collection !== 'entries' ||
    !document(expectedDocument) ||
    !array(dependencies) ||
    dependencies.length > 4096 ||
    !array(reviewedRecord.bindings) ||
    !(reviewedRecord.body === null || array(reviewedRecord.body))
  )
    return invalid();

  const byLogicalKey = new Map<string, Dependency>();
  const physicalKeys = new Set<string>();
  for (const dependency of dependencies) {
    if (!plain(dependency)) return invalid();
    const { reviewedRecord: record, expectedDocument: doc } = dependency;
    if (
      !dependencyRecord(record) ||
      byLogicalKey.has(record.id) ||
      !document(doc) ||
      doc.owner !== expectedDocument.owner ||
      doc._status !== 'draft'
    )
      return invalid();

    const physicalKey = record.collection + ':' + doc.id;
    if (physicalKeys.has(physicalKey)) return invalid();
    byLogicalKey.set(record.id, { reviewedRecord: record, expectedDocument: doc });
    physicalKeys.add(physicalKey);
  }

  const used = new Set<string>();
  function resolve(key: unknown, collection: Collection): number {
    if (!targetValid(key, collection)) throw new Error('Invalid dependency');
    const item = byLogicalKey.get(key);
    if (!item || item.reviewedRecord.collection !== collection)
      throw new Error('Missing dependency');
    used.add(key);
    return item.expectedDocument.id;
  }

  try {
    const { fields } = reviewedRecord;
    if (
      !plain(fields) ||
      ['owner', 'id', '_status', 'body', 'categories', 'cover'].some((key) =>
        Object.hasOwn(fields, key),
      )
    )
      return invalid();

    const intended: Row = {
      ...fields,
      id: expectedDocument.id,
      owner: expectedDocument.owner,
      _status: 'draft',
    };
    const seen = new Set<'categories' | 'cover'>();
    for (const binding of reviewedRecord.bindings) {
      if (!plain(binding)) return invalid();
      const { field, targets, many } = binding;
      if (
        (field !== 'categories' && field !== 'cover') ||
        seen.has(field) ||
        !array(targets) ||
        !targets.length ||
        new Set(targets).size !== targets.length ||
        many !== (field === 'categories') ||
        (!many && targets.length !== 1)
      )
        return invalid();
      seen.add(field);
      const ids = targets.map((key) =>
        resolve(key, field === 'categories' ? 'categories' : 'media'),
      );
      intended[field] = many ? ids : ids[0];
    }
    if (reviewedRecord.body !== null) {
      intended.body = reviewedRecord.body.map((block) => {
        if (
          !plain(block) ||
          !plain(block.fields) ||
          Object.hasOwn(block.fields, 'media') ||
          Object.hasOwn(block.fields, 'id')
        )
          throw new Error('Invalid block');
        if (block.fields.blockType === 'image')
          return { ...block.fields, media: resolve(block.mediaTarget, 'media') };
        if (block.mediaTarget !== null) throw new Error('Invalid block dependency');
        return block.fields;
      });
    }
    if (used.size !== byLogicalKey.size) return denied('resolved-document-divergence');

    return {
      classification: 'expectation-prepared',
      reviewedRecord,
      expectedDocument,
      intended,
      dependencies: [...byLogicalKey.values()],
      logicalKeys: [...byLogicalKey.keys()],
      physicalKeys: [...physicalKeys],
      authorized: false,
    };
  } catch {
    return invalid();
  }
}
