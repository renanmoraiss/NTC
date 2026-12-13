// Fixed synthetic batch. No institutional inputs or public runtime entry point.
const prefix = 'import-batch-proof-';
const validId = (id) =>
  (Number.isSafeInteger(id) && id > 0) ||
  (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id));
const relationId = (value) => (value && typeof value === 'object' ? value.id : value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function fixtures() {
  const item = (collection, key, title, values = {}, references = {}) => ({
    collection,
    key,
    slug: prefix + key,
    title,
    values,
    references,
  });
  return [
    item('categories', 'category-a', 'Synthetic A'),
    item('categories', 'category-b', 'Synthetic B'),
    item(
      'entries',
      'entry',
      'Synthetic entry',
      {
        kind: 'post',
        body: [{ blockType: 'paragraph', runs: [{ text: 'Synthetic body', format: 'plain' }] }],
      },
      { categories: ['category-b', 'category-a'] },
    ),
    item('services', 'service', 'Synthetic service', {}, { page: 'entry' }),
    item('laboratories', 'lab', 'Synthetic laboratory', { code: 'SYN' }, { services: ['service'] }),
    item(
      'equipment',
      'equipment',
      'Synthetic equipment',
      { kind: 'equipment' },
      {
        laboratory: 'lab',
      },
    ),
    item('people', 'person', 'Synthetic person', { membership: 'unverified' }),
    item('partners', 'partner', 'Synthetic partner'),
    item(
      'publications',
      'publication',
      'Synthetic publication',
      { year: 2020 },
      {
        people: ['person'],
      },
    ),
    item(
      'projects',
      'project',
      'Synthetic project',
      {},
      {
        people: ['person'],
        partners: ['partner'],
        laboratories: ['lab'],
      },
    ),
  ];
}

// Explicitly account for optional native fields; a change is a conflict, not an overwrite.
const optional = {
  categories: [],
  entries: ['summary', 'publicationDate', 'sourceDate', 'sourceModified', 'cover'],
  services: ['description', 'body'],
  laboratories: ['area', 'description', 'installations', 'registryUrl', 'source', 'photos'],
  equipment: ['brand', 'model', 'year', 'description', 'source', 'photo'],
  people: [
    'position',
    'biography',
    'profileUrl',
    'lattesUrl',
    'linkedinUrl',
    'publicEmail',
    'trainingGroup',
    'source',
    'portrait',
  ],
  partners: ['description', 'website', 'logo'],
  publications: ['citation', 'publicationUrl', 'doi'],
  projects: ['description', 'source'],
};
const absent = (value) => value == null || (Array.isArray(value) && value.length === 0);

function sameBody(body) {
  return (
    Array.isArray(body) &&
    body.length === 1 &&
    body[0].blockType === 'paragraph' &&
    absent(body[0].blockName) &&
    Array.isArray(body[0].runs) &&
    body[0].runs.length === 1 &&
    body[0].runs[0].text === 'Synthetic body' &&
    body[0].runs[0].format === 'plain' &&
    absent(body[0].runs[0].href)
  );
}

function matches(doc, record, data, owner) {
  if (
    !doc ||
    !validId(doc.id) ||
    doc.slug !== record.slug ||
    doc.title !== record.title ||
    relationId(doc.owner) !== owner ||
    doc._status !== 'draft'
  )
    return false;
  for (const [field, value] of Object.entries(record.values)) {
    if (field === 'body' ? !sameBody(doc.body) : !same(doc[field], value)) return false;
  }
  for (const field of Object.keys(record.references)) {
    const actual = doc[field];
    const expected = data[field];
    if (
      Array.isArray(expected)
        ? !Array.isArray(actual) || !same(actual.map(relationId), expected)
        : relationId(actual) !== expected
    )
      return false;
  }
  return optional[record.collection].every((field) => absent(doc[field]));
}

function resolvedData(record, ids, owner) {
  const data = {
    slug: record.slug,
    title: record.title,
    ...record.values,
    owner,
    _status: 'draft',
  };
  const resolve = (key) => {
    if (!ids.has(key)) throw new Error('Unresolved synthetic dependency');
    return ids.get(key);
  };
  for (const [field, keys] of Object.entries(record.references))
    data[field] = Array.isArray(keys) ? keys.map(resolve) : resolve(keys);
  return data;
}

async function lookup(payload, record, options) {
  const found = await payload.find({
    ...options,
    collection: record.collection,
    where: { slug: { equals: record.slug } },
    limit: 2,
    depth: 0,
    overrideAccess: true,
    draft: true,
  });
  if (!Array.isArray(found.docs) || found.docs.length > 1 || found.totalDocs !== found.docs.length)
    throw new Error('Ambiguous synthetic batch identity');
  return found.docs[0];
}

// Not a proof of managed provenance. Matching fixtures are allowed only in a dedicated PoC.
export async function runSyntheticBatch(payload, owner, { failAfter = null } = {}) {
  if (!validId(owner)) throw new Error('Invalid synthetic batch owner');
  const records = fixtures();
  if (
    failAfter !== null &&
    (!Number.isInteger(failAfter) || failAfter < 1 || failAfter > records.length)
  )
    throw new Error('Invalid synthetic failure injection');
  const tx = await payload.db.beginTransaction();
  if (tx == null) throw new Error('Transactions required');
  const req = { transactionID: tx };
  const ids = new Map();
  const collectionIds = new Map();
  let created = 0;
  let unchanged = 0;
  try {
    const actor = await payload.findByID({
      collection: 'users',
      id: owner,
      depth: 0,
      overrideAccess: true,
      req,
    });
    if (
      actor.id !== owner ||
      actor.email !== 'import-batch-proof@example.invalid' ||
      actor.role !== 'author' ||
      actor.status !== 'active'
    )
      throw new Error('Synthetic batch owner mismatch');

    for (const [index, record] of records.entries()) {
      const data = resolvedData(record, ids, owner);
      let doc = await lookup(payload, record, { req });
      if (doc) {
        if (!matches(doc, record, data, owner)) throw new Error('Synthetic batch conflict');
        unchanged++;
      } else {
        doc = await payload.create({
          collection: record.collection,
          depth: 0,
          overrideAccess: true,
          draft: true,
          req,
          data,
        });
        if (!matches(doc, record, data, owner))
          throw new Error('Synthetic batch creation mismatch');
        created++;
      }
      // Payload numeric IDs are collection-local. Do not compare them across collections.
      if (ids.has(record.key)) throw new Error('Duplicate synthetic fixture key');
      const used = collectionIds.get(record.collection) ?? new Set();
      if (used.has(doc.id)) throw new Error('Duplicate persisted identity within collection');
      used.add(doc.id);
      collectionIds.set(record.collection, used);
      ids.set(record.key, doc.id);
      if (index + 1 === failAfter) throw new Error('Injected synthetic batch failure');
    }
  } catch (error) {
    try {
      await payload.db.rollbackTransaction(tx);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'Batch rollback not confirmed');
    }
    throw error;
  }
  try {
    await payload.db.commitTransaction(tx);
  } catch (error) {
    try {
      await payload.db.rollbackTransaction(tx);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Batch commit unknown; cleanup failed');
    }
    throw new Error('Batch commit unknown; reconcile before retry', { cause: error });
  }
  try {
    for (const record of records) {
      const data = resolvedData(record, ids, owner);
      const doc = await lookup(payload, record, {});
      if (!matches(doc, record, data, owner) || doc.id !== ids.get(record.key))
        throw new Error('Persisted synthetic batch mismatch');
    }
  } catch (error) {
    throw new Error('Batch commit not independently confirmed; reconcile before retry', {
      cause: error,
    });
  }
  return { created, unchanged, verified: records.length };
}
