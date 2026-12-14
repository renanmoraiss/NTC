// Read-only semantic projection for the isolated migration review. No authorization or writes.
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;
const own = (value, key) => Object.hasOwn(value, key);
const plain = (value) =>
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
const fail = () => {
  throw new Error('Invalid persisted content projection');
};

function checkKeys(value, allowed) {
  if (!plain(value) || Reflect.ownKeys(value).some((key) => !allowed.includes(key))) fail();
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !own(descriptor, 'value')) fail();
  }
}

function checkedArray(value, field) {
  if (value == null && !field.required) return [];
  if (
    !Array.isArray(value) ||
    value.length < (field.minRows ?? (field.required ? 1 : 0)) ||
    value.length > (field.maxRows ?? Infinity)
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

function validateRowId(row) {
  if (own(row, 'id') && (typeof row.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.id)))
    fail();
}

function rows(value, field, project) {
  const ids = new Set();
  return checkedArray(value, field).map((row) => {
    if (!plain(row)) fail();
    validateRowId(row);
    if (own(row, 'id')) {
      if (ids.has(row.id)) fail();
      ids.add(row.id);
    }
    return project(row);
  });
}

function projectFields(fields, value, extra = []) {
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

function projectField(field, value) {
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
      const block = field.blocks.find((item) => item.slug === row.blockType);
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
    if (!field.options.includes(value)) fail();
  } else if (field.type === 'number') {
    if (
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

function projectMedia(doc, definition) {
  if (
    typeof doc.filename !== 'string' ||
    !/^[^/\\\x00-\x1f\x7f]+$/u.test(doc.filename) ||
    ['.', '..'].includes(doc.filename) ||
    !definition.upload.mimeTypes.includes(doc.mimeType) ||
    ![doc.filesize, doc.width, doc.height].every(positiveId)
  )
    fail();
  for (const name of ['focalX', 'focalY']) {
    if (doc[name] != null && (!Number.isFinite(doc[name]) || doc[name] < 0 || doc[name] > 100))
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
export function projectPersistedDocument(collection, doc, definitions) {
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
  if (!positiveId(doc.id) || !['draft', 'published'].includes(doc._status)) fail();
  for (const name of ['createdAt', 'updatedAt']) {
    if (
      doc[name] != null &&
      (typeof doc[name] !== 'string' ||
        !Number.isFinite(Date.parse(doc[name])) ||
        new Date(doc[name]).toISOString() !== doc[name])
    )
      fail();
  }
  if (isMedia) Object.assign(projectedData, projectMedia(doc, definition));
  const lookupValue = isMedia ? projectedData.filename : projectedData.slug;
  if (typeof lookupValue !== 'string' || !lookupValue) fail();
  return { id: doc.id, status: doc._status, lookupValue, projectedData };
}
