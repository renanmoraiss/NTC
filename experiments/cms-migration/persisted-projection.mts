// Read-only semantic projection for the isolated migration review. No authorization or writes.
type Row = Record<string, unknown>;
type Field = {
  name: string;
  type: string;
  required?: boolean;
  hasMany?: boolean;
  minRows?: number;
  maxRows?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  fields?: readonly Field[];
  blocks?: readonly { slug: string; fields: readonly Field[] }[];
  options?: readonly unknown[];
  validate?: (value: unknown) => unknown;
};
type Definition = {
  slug: string;
  fields: readonly Field[];
  upload?: { mimeTypes: readonly unknown[] };
};
export type PersistedProjection = {
  id: number;
  status: 'draft' | 'published';
  lookupValue: string;
  projectedData: Row;
};

const positiveId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const own = (value: object, key: PropertyKey) => Object.hasOwn(value, key);
const plain = (value: unknown): value is Row =>
  value !== null &&
  typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const collections = [
  'entries',
  'categories',
  'laboratories',
  'equipment',
  'people',
  'publications',
  'partners',
  'projects',
  'services',
  'media',
];
const mediaFields = [
  'filename',
  'mimeType',
  'filesize',
  'width',
  'height',
  'focalX',
  'focalY',
  'url',
  'thumbnailURL',
];
function fail(): never {
  throw new Error('Invalid persisted content projection');
}

function checkKeys(value: unknown, allowed: readonly string[]): asserts value is Row {
  if (
    !plain(value) ||
    Reflect.ownKeys(value).some((key) => typeof key !== 'string' || !allowed.includes(key))
  )
    fail();
  checkDataProperties(value);
}

function checkDataProperties(value: object) {
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !own(descriptor, 'value')) fail();
  }
}

function checkedArray(value: unknown, field: Field): unknown[] {
  if (value == null && !field.required) return [];
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length < (field.minRows ?? (field.required ? 1 : 0)) ||
    value.length > (field.maxRows ?? Infinity)
  )
    fail();
  // Sparse arrays and non-index properties are not an admissible persisted snapshot.
  if (Reflect.ownKeys(value).length !== value.length + 1) fail();
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !descriptor.enumerable || !own(descriptor, 'value')) fail();
  }
  return value;
}

function validateRowId(row: Row) {
  if (own(row, 'id') && (typeof row.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.id)))
    fail();
}

function rows(value: unknown, field: Field, project: (row: Row) => Row): Row[] {
  const ids = new Set<unknown>();
  return checkedArray(value, field).map((row) => {
    if (!plain(row)) fail();
    checkDataProperties(row);
    validateRowId(row);
    if (own(row, 'id')) {
      if (ids.has(row.id)) fail();
      ids.add(row.id);
    }
    return project(row);
  });
}

function projectFields(fields: readonly Field[], value: unknown, extra: readonly string[] = []): Row {
  const names = fields.map((field) => field.name);
  if (new Set(names).size !== names.length || names.some((name) => extra.includes(name))) fail();
  checkKeys(value, [...names, ...extra]);
  return Object.fromEntries(
    fields.map((field) => [
      field.name,
      projectField(field, own(value, field.name) ? value[field.name] : undefined),
    ]),
  );
}

function projectField(field: Field, value: unknown): unknown {
  if (field.type === 'relationship' || field.type === 'upload') {
    if (field.hasMany) {
      const ids = checkedArray(value, field);
      if (!ids.every(positiveId) || new Set(ids).size !== ids.length) fail();
      return [...ids];
    }
    if (value == null && !field.required) return null;
    if (!positiveId(value)) fail(); // depth: 0, PostgreSQL numeric IDs only
    return value;
  }
  if (field.type === 'array') {
    const fields = field.fields;
    if (!fields) fail();
    return rows(value, field, (row) => projectFields(fields, row, ['id']));
  }
  if (field.type === 'blocks') {
    return rows(value, field, (row) => {
      const block = field.blocks?.find((item) => item.slug === row.blockType);
      if (!block || (row.blockName != null && typeof row.blockName !== 'string')) fail();
      return {
        blockType: block.slug,
        blockName: row.blockName ?? null,
        ...projectFields(block.fields, row, ['id', 'blockType', 'blockName']),
      };
    });
  }
  if (!['text', 'textarea', 'email', 'select', 'number', 'date'].includes(field.type)) fail();
  if (value == null) {
    if (field.required) fail();
    return null;
  }
  if (['text', 'textarea', 'email'].includes(field.type)) {
    if (
      typeof value !== 'string' ||
      (field.required && !value.trim()) ||
      value.length > (field.maxLength ?? Infinity)
    )
      fail();
  } else if (field.type === 'select') {
    if (!field.options?.includes(value)) fail();
  } else if (field.type === 'number') {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < (field.min ?? -Infinity) ||
      value > (field.max ?? Infinity)
    )
      fail();
  } else if (
    typeof value !== 'string' ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  )
    fail();
  if (field.validate && field.validate(value) !== true) fail();
  return value;
}

function projectMedia(doc: Row, definition: Definition): Row {
  if (
    typeof doc.filename !== 'string' ||
    !/^[^/\\\x00-\x1f\x7f]+$/u.test(doc.filename) ||
    ['.', '..'].includes(doc.filename) ||
    !definition.upload?.mimeTypes.includes(doc.mimeType) ||
    ![doc.filesize, doc.width, doc.height].every(positiveId)
  )
    fail();
  for (const name of ['focalX', 'focalY']) {
    const value = doc[name];
    if (
      value != null &&
      (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100)
    )
      fail();
  }
  for (const name of ['url', 'thumbnailURL']) {
    if (doc[name] != null && typeof doc[name] !== 'string') fail();
  }
  return Object.fromEntries(mediaFields.map((name) => [name, doc[name] ?? null]));
}

// Definitions must be supplied by trusted local code, never by an external request.
// System timestamps and generated nested IDs are not semantic content. Top-level identity,
// status, owner, optional values, block labels, order and upload metadata are retained.
export function projectPersistedDocument(
  collection: string,
  doc: unknown,
  definitions: readonly Definition[],
): PersistedProjection {
  if (
    !Array.isArray(definitions) ||
    definitions.length !== collections.length ||
    new Set(definitions.map((item) => item.slug)).size !== collections.length ||
    !definitions.every((item) => collections.includes(item.slug))
  )
    fail();
  const definition = definitions.find((item) => item.slug === collection);
  if (!definition || !plain(doc)) fail();
  const metadata = ['id', '_status', 'createdAt', 'updatedAt'];
  const isMedia = collection === 'media';
  const projectedData = projectFields(definition.fields, doc, [
    ...metadata,
    ...(isMedia ? mediaFields : []),
  ]);
  if (!positiveId(doc.id) || (doc._status !== 'draft' && doc._status !== 'published')) fail();
  for (const name of ['createdAt', 'updatedAt']) {
    const value = doc[name];
    if (
      value != null &&
      (typeof value !== 'string' ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString() !== value)
    )
      fail();
  }
  if (isMedia) Object.assign(projectedData, projectMedia(doc, definition));
  const lookupValue = isMedia ? projectedData.filename : projectedData.slug;
  if (typeof lookupValue !== 'string' || !lookupValue) fail();
  return { id: doc.id, status: doc._status, lookupValue, projectedData };
}
