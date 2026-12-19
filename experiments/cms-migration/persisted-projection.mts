// Read-only semantic projection for the isolated migration review. No authorization or writes.
type Row = Record<string, unknown>;
type NamedField = Row & { name: string };
type PersistedProjection = {
  id: number;
  status: 'draft' | 'published';
  lookupValue: string;
  projectedData: Row;
};

const positiveId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const own = (value: object, key: PropertyKey) => Object.hasOwn(value, key);
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const plain = (value: unknown): value is Row =>
  value !== null &&
  typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const namedField = (value: unknown): value is NamedField =>
  plain(value) && typeof value.name === 'string';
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
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !own(descriptor, 'value')) fail();
  }
}

function limit(value: unknown, fallback: number): number {
  if (value == null) return fallback;
  if (typeof value !== 'number') fail();
  return value;
}

function checkedArray(value: unknown, field: Row): unknown[] {
  if (value == null && !field.required) return [];
  if (
    !array(value) ||
    value.length < limit(field.minRows, field.required ? 1 : 0) ||
    value.length > limit(field.maxRows, Infinity)
  )
    fail();
  // Sparse arrays and non-index properties are not an admissible persisted snapshot.
  if (
    Object.keys(value).length !== value.length ||
    Array.from({ length: value.length }, (_, i) => i).some((i) => !own(value, i))
  )
    fail();
  return value;
}

function rowId(row: Row): string | undefined {
  if (!own(row, 'id')) return undefined;
  const id = row.id;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) fail();
  return id;
}

function rows<T>(value: unknown, field: Row, project: (row: Row) => T): T[] {
  const ids = new Set<string>();
  return checkedArray(value, field).map((row) => {
    if (!plain(row)) fail();
    const id = rowId(row);
    if (id !== undefined) {
      if (ids.has(id)) fail();
      ids.add(id);
    }
    return project(row);
  });
}

function projectFields(fields: unknown, value: unknown, extra: readonly string[] = []): Row {
  if (!array(fields) || !fields.every(namedField)) fail();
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

function projectField(field: NamedField, value: unknown): unknown {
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
    return rows(value, field, (row) => projectFields(field.fields, row, ['id']));
  }
  if (field.type === 'blocks') {
    return rows(value, field, (row) => {
      if (!array(field.blocks)) fail();
      const block = field.blocks.find((item) => plain(item) && item.slug === row.blockType);
      if (!plain(block) || (row.blockName != null && typeof row.blockName !== 'string')) fail();
      return {
        blockType: block.slug,
        blockName: row.blockName ?? null,
        ...projectFields(block.fields, row, ['id', 'blockType', 'blockName']),
      };
    });
  }
  if (
    typeof field.type !== 'string' ||
    !['text', 'textarea', 'email', 'select', 'number', 'date'].includes(field.type)
  )
    fail();
  if (value == null) {
    if (field.required) fail();
    return null;
  }
  if (['text', 'textarea', 'email'].includes(field.type)) {
    if (
      typeof value !== 'string' ||
      (field.required && !value.trim()) ||
      value.length > limit(field.maxLength, Infinity)
    )
      fail();
  } else if (field.type === 'select') {
    if (!array(field.options) || !field.options.includes(value)) fail();
  } else if (field.type === 'number') {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < limit(field.min, -Infinity) ||
      value > limit(field.max, Infinity)
    )
      fail();
  } else if (
    typeof value !== 'string' ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  )
    fail();
  if (field.validate && (typeof field.validate !== 'function' || field.validate(value) !== true))
    fail();
  return value;
}

function projectMedia(doc: Row, definition: Row): Row {
  const { upload } = definition;
  if (
    typeof doc.filename !== 'string' ||
    !/^[^/\\\x00-\x1f\x7f]+$/u.test(doc.filename) ||
    ['.', '..'].includes(doc.filename) ||
    !plain(upload) ||
    !array(upload.mimeTypes) ||
    !upload.mimeTypes.includes(doc.mimeType) ||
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
  definitions: unknown,
): PersistedProjection {
  if (
    !array(definitions) ||
    definitions.length !== collections.length ||
    !definitions.every(plain) ||
    new Set(definitions.map((item) => item.slug)).size !== collections.length ||
    !definitions.every((item) => typeof item.slug === 'string' && collections.includes(item.slug))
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
    const timestamp = doc[name];
    if (
      timestamp != null &&
      (typeof timestamp !== 'string' ||
        !Number.isFinite(Date.parse(timestamp)) ||
        new Date(timestamp).toISOString() !== timestamp)
    )
      fail();
  }
  if (isMedia) Object.assign(projectedData, projectMedia(doc, definition));
  const lookupValue = isMedia ? projectedData.filename : projectedData.slug;
  if (typeof lookupValue !== 'string' || !lookupValue) fail();
  return { id: doc.id, status: doc._status, lookupValue, projectedData };
}
