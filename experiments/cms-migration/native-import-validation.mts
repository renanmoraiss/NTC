import { fingerprint } from './canonical-fingerprint.mts';

type Row = Record<string, unknown>;
type Field = {
  name: string;
  type: string;
  hasMany?: boolean;
  relationTo?: string;
  blocks?: readonly { slug: string }[];
};
type Definition = { slug: string; fields: readonly Field[] };
type Mime = 'image/png' | 'image/jpeg' | 'image/webp';
type Media = { sha256: string; bytes: number; mime: Mime };
type RecordInput = {
  id: string;
  collection: string;
  lookup: { field: string; value: string };
  fields: Row;
  bindings: readonly { field: string; many: boolean; targets: readonly string[] }[];
  body: readonly { fields: Row; mediaTarget: string | null }[] | null;
  media: Media | null;
  sourceFingerprint: string;
  candidateFingerprint: string;
};
type Expected = (
  record: RecordInput,
  data: Row,
  id: number,
  file: (Media & { width: number; height: number }) | null,
) => unknown;

export const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const hex = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const plain = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
export function check(condition: unknown, message = 'Invalid reviewed migration data'): asserts condition {
  if (!condition) throw new Error(message);
}
function exact(value: unknown, keys: readonly string[]): boolean {
  return (
    plain(value) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      return d && Object.hasOwn(d, 'value');
    })
  );
}
export function array(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    Object.keys(value).length === value.length &&
    Array.from({ length: value.length }, (_, i) => Object.hasOwn(value, i)).every(Boolean)
  );
}

export function resolveData(record: RecordInput, owner: number, ids: ReadonlyMap<string, number>): Row {
  const data: Row = { ...structuredClone(record.fields), owner };
  for (const binding of record.bindings) {
    const targets = binding.targets.map((id) => {
      const target = ids.get(id);
      check(positive(target), 'Missing migration dependency');
      return target;
    });
    data[binding.field] = binding.many ? targets : targets[0];
  }
  if (record.body !== null)
    data.body = record.body.map((block) => {
      const fields = structuredClone(block.fields);
      if (block.mediaTarget === null) return fields;
      const target = ids.get(block.mediaTarget);
      check(positive(target), 'Missing migration dependency');
      return { ...fields, media: target };
    });
  return data;
}

// Validate the operator-reviewed batch before any filesystem or database operation.
export function prepareReviewedBatch(
  definitions: readonly Definition[],
  reviewed: readonly RecordInput[],
  ownerId: unknown,
  mediaOptions: { readMedia?: unknown; storageDir?: unknown; sharp?: unknown },
  expected: Expected,
) {
  check(positive(ownerId) && array(reviewed) && reviewed.length > 0 && reviewed.length <= 1000);
  check(
    array(definitions) &&
      definitions.length === 10 &&
      new Set(definitions.map((x) => x.slug)).size === 10,
  );
  const records = structuredClone(reviewed);
  const schema = new Map(definitions.map((x) => [x.slug, x]));
  const seen = new Map<string, RecordInput>();
  const lookups = new Set<string>();
  const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
  for (const r of records) {
    check(
      exact(r, [
        'id',
        'collection',
        'lookup',
        'fields',
        'bindings',
        'body',
        'media',
        'sourceFingerprint',
        'candidateFingerprint',
      ]),
    );
    const definition = schema.get(r.collection);
    check(
      definition &&
        typeof r.id === 'string' &&
        r.id.startsWith(r.collection + ':') &&
        r.id.length <= 600 &&
        r.id.length > r.collection.length + 1 &&
        !seen.has(r.id),
    );
    check(hex(r.sourceFingerprint) && hex(r.candidateFingerprint));
    const isMedia = r.collection === 'media';
    check(
      exact(r.lookup, ['field', 'value']) &&
        r.lookup.field === (isMedia ? 'filename' : 'slug') &&
        typeof r.lookup.value === 'string' &&
        r.lookup.value.length > 0,
    );
    const lookupKey = r.collection + ':' + r.lookup.value;
    check(!lookups.has(lookupKey));
    lookups.add(lookupKey);
    check(plain(r.fields) && array(r.bindings));
    for (const key of Object.keys(r.fields)) {
      const field = definition.fields.find((x) => x.name === key);
      check(
        field &&
          !['owner', 'id', '_status'].includes(key) &&
          ['text', 'textarea', 'email', 'date', 'number', 'select'].includes(field.type),
      );
    }
    if (!isMedia) check(r.fields.slug === r.lookup.value && r.media === null);
    const fields = new Set<string>();
    for (const b of r.bindings) {
      check(
        exact(b, ['field', 'many', 'targets']) &&
          b.field !== 'owner' &&
          !fields.has(b.field) &&
          array(b.targets) &&
          b.targets.length > 0 &&
          new Set(b.targets).size === b.targets.length,
      );
      const field = definition.fields.find((x) => x.name === b.field);
      check(
        field &&
          ['relationship', 'upload'].includes(field.type) &&
          typeof field.relationTo === 'string' &&
          b.many === (field.hasMany === true) &&
          (b.many || b.targets.length === 1),
      );
      check(b.targets.every((id) => seen.get(id)?.collection === field.relationTo));
      fields.add(b.field);
    }
    if (r.body !== null) {
      check(array(r.body));
      const field = definition.fields.find((x) => x.name === 'body' && x.type === 'blocks');
      check(field?.blocks);
      for (const b of r.body) {
        check(
          exact(b, ['fields', 'mediaTarget']) &&
            plain(b.fields) &&
            !Object.hasOwn(b.fields, 'media') &&
            !Object.hasOwn(b.fields, 'id'),
        );
        check(field.blocks.some((x) => x.slug === b.fields.blockType));
        check(
          b.fields.blockType === 'image'
            ? b.mediaTarget !== null && seen.get(b.mediaTarget)?.collection === 'media'
            : b.mediaTarget === null,
        );
      }
    }
    if (isMedia) {
      check(
        r.media &&
          exact(r.media, ['sha256', 'bytes', 'mime']) &&
          hex(r.media.sha256) &&
          positive(r.media.bytes) &&
          Object.hasOwn(extension, r.media.mime),
      );
      check(
        typeof r.fields.sourcePath === 'string' &&
          r.fields.sourcePath.length > 0 &&
          r.fields.rights === 'authorized',
        'Media rights or source not reviewed',
      );
      check(
        r.lookup.value ===
          `ntc-${fingerprint(r.fields.sourcePath)}-${r.media.sha256}.${extension[r.media.mime]}`,
      );
      check(
        typeof mediaOptions.readMedia === 'function' &&
          typeof mediaOptions.storageDir === 'string' &&
          typeof mediaOptions.sharp === 'function',
      );
    }
    // Validate using placeholders for already ordered relations, before any storage or DB write.
    const fake = new Map([...seen.keys()].map((id, index) => [id, index + 1]));
    expected(
      r,
      resolveData(r, ownerId, fake),
      1,
      isMedia && r.media ? { ...r.media, width: 1, height: 1 } : null,
    );
    seen.set(r.id, r);
  }
  return records;
}
