import { isDeepStrictEqual } from 'node:util';
import { validReferenceId } from './native-draft-structure-contract.mts';

type Row = Record<string, unknown>;
type Collection = 'categories' | 'media';
type ExpectedDocument = Row & { id: number; owner: number };
type Dependency = { reviewedRecord: Row & { id: string; collection: Collection }; expectedDocument: ExpectedDocument };
type Reason = 'invalid-dependency-expectation' | 'resolved-document-divergence';
export type DependencyExpectation =
  | { classification: 'blocked'; reason: Reason; authorized: false }
  | { classification: 'ready'; reviewedRecord: Row; expectedDocument: ExpectedDocument; dependencies: Dependency[]; logicalKeys: string[]; physicalKeys: string[]; authorized: false };
const denied = (reason: Reason): DependencyExpectation => ({ classification: 'blocked', reason, authorized: false });
const plain = (value: unknown): value is Row => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const hex = (value: unknown): boolean => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const targetValid = (key: unknown, collection: Collection): key is string => typeof key === 'string' && key.startsWith(collection + ':') &&
  key.length > collection.length + 1 && key.length <= 600 && !/[\u0000-\u001f\u007f]/u.test(key);
function document(value: unknown): value is ExpectedDocument {
  return plain(value) && validReferenceId(value.id) && validReferenceId(value.owner);
}
function dependency(value: unknown, owner: number): value is Dependency {
  if (!plain(value)) return false;
  const record = value.reviewedRecord;
  const doc = value.expectedDocument;
  return plain(record) && (record.collection === 'categories' || record.collection === 'media') &&
    targetValid(record.id, record.collection) && document(doc) && doc.owner === owner && doc._status === 'draft' &&
    hex(record.sourceFingerprint) && hex(record.candidateFingerprint);
}

// Pure reconstruction using independent expected IDs and the existing semantic projector.
// A ready expectation is diagnostic input only, never adoption authorization.
export function prepareDependencyExpectation(input: unknown, project: (doc: Row) => unknown): DependencyExpectation {
  if (!plain(input)) return denied('invalid-dependency-expectation');
  const { reviewedRecord, expectedDocument, dependencies } = input;
  if (!plain(reviewedRecord) || reviewedRecord.collection !== 'entries' || !document(expectedDocument) ||
      !array(dependencies) || dependencies.length > 4096 || !array(reviewedRecord.bindings) ||
      !(reviewedRecord.body === null || array(reviewedRecord.body))) return denied('invalid-dependency-expectation');
  const map = new Map<string, Dependency>();
  const physicalKeys = new Set<string>();
  const validated: Dependency[] = [];
  for (const item of dependencies) {
    if (!dependency(item, expectedDocument.owner)) return denied('invalid-dependency-expectation');
    const { reviewedRecord: record, expectedDocument: doc } = item;
    const physical = record.collection + ':' + doc.id;
    if (map.has(record.id) || physicalKeys.has(physical)) return denied('invalid-dependency-expectation');
    map.set(record.id, item);
    physicalKeys.add(physical);
    validated.push(item);
  }
  const used = new Set<string>();
  function resolve(key: unknown, collection: Collection): number {
    if (!targetValid(key, collection)) throw new Error('Invalid dependency');
    const item = map.get(key);
    if (!item || item.reviewedRecord.collection !== collection) throw new Error('Missing dependency');
    used.add(key);
    return item.expectedDocument.id;
  }
  try {
    const fields = reviewedRecord.fields;
    if (!plain(fields) || ['owner', 'id', '_status', 'body', 'categories', 'cover'].some(key => Object.hasOwn(fields, key)))
      return denied('invalid-dependency-expectation');
    const intended: Row = { ...fields, id: expectedDocument.id, owner: expectedDocument.owner, _status: 'draft' };
    const seen = new Set<string>();
    for (const binding of reviewedRecord.bindings) {
      if (!plain(binding) || (binding.field !== 'categories' && binding.field !== 'cover') ||
          seen.has(binding.field) || !array(binding.targets) || binding.targets.length === 0 ||
          new Set(binding.targets).size !== binding.targets.length || binding.many !== (binding.field === 'categories') ||
          (!binding.many && binding.targets.length !== 1)) return denied('invalid-dependency-expectation');
      seen.add(binding.field);
      const ids = binding.targets.map(key => resolve(key, binding.many ? 'categories' : 'media'));
      intended[binding.field] = binding.many ? ids : ids[0];
    }
    if (reviewedRecord.body !== null) {
      intended.body = reviewedRecord.body.map(block => {
        if (!plain(block) || !plain(block.fields) || Object.hasOwn(block.fields, 'media') || Object.hasOwn(block.fields, 'id'))
          throw new Error('Invalid block');
        if (block.fields.blockType === 'image') return { ...block.fields, media: resolve(block.mediaTarget, 'media') };
        if (block.mediaTarget !== null) throw new Error('Invalid block dependency');
        return block.fields;
      });
    }
    if (used.size !== map.size || !isDeepStrictEqual(project(intended), project(expectedDocument)))
      return denied('resolved-document-divergence');
  } catch {
    return denied('invalid-dependency-expectation');
  }
  return { classification: 'ready', reviewedRecord, expectedDocument, dependencies: validated,
    logicalKeys: [...map.keys()], physicalKeys: [...physicalKeys], authorized: false };
}
