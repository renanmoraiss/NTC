import { fingerprint } from './payload-contract.mjs';
import { classifyManagedDraft } from './institutional-import.mjs';

export const provenanceCollection = 'import-provenance';
const deny = () => false;
const hex = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const validId = (value) => Number.isSafeInteger(value) && value > 0;
const immutable = { create: deny, update: deny };
const collections = [
  'categories',
  'entries',
  'services',
  'laboratories',
  'equipment',
  'people',
  'partners',
  'publications',
  'projects',
  'media',
];

// Candidate for the isolated provenance experiment. No public API or editorial mutation.
export function createProvenanceCollection() {
  const text = (name, maxLength, unique = false) => ({
    name,
    type: 'text',
    required: true,
    maxLength,
    access: immutable,
    ...(unique ? { unique: true, index: true } : {}),
  });
  return {
    slug: provenanceCollection,
    endpoints: false,
    admin: { hidden: true, useAsTitle: 'logicalKey' },
    access: { create: deny, read: deny, update: deny, delete: deny },
    fields: [
      text('logicalKey', 600, true),
      text('physicalKey', 160, true),
      {
        name: 'contentCollection',
        type: 'select',
        required: true,
        options: [...collections],
        access: immutable,
      },
      {
        name: 'documentId',
        type: 'number',
        required: true,
        min: 1,
        validate: (value) => validId(value) || 'Invalid document ID',
        access: immutable,
      },
      ...['operationFingerprint', 'dataFingerprint'].map((name) => ({
        ...text(name, 64),
        validate: (value) => hex(value) || 'Invalid fingerprint',
      })),
    ],
  };
}

const physical = (collection, id) => collection + ':' + id;
const relationId = (value) => (value && typeof value === 'object' ? value.id : value);
const optional = (value) => (value == null ? null : value);
const list = (value) => (value == null ? [] : value);
const fixture = [
  {
    collection: 'categories',
    slug: 'import-provenance-proof-category',
    title: 'Synthetic category',
  },
  { collection: 'entries', slug: 'import-provenance-proof-entry', title: 'Synthetic entry' },
];

function project(doc, collection) {
  const data = { slug: doc.slug, title: doc.title, owner: relationId(doc.owner) };
  if (collection === 'entries') {
    Object.assign(data, {
      kind: doc.kind,
      categories: list(doc.categories).map(relationId),
      body: list(doc.body),
      summary: optional(doc.summary),
      publicationDate: optional(doc.publicationDate),
      sourceDate: optional(doc.sourceDate),
      sourceModified: optional(doc.sourceModified),
      cover: optional(relationId(doc.cover)),
    });
  }
  return data;
}

function expectedFor(record, owner, categoryId) {
  const { collection, slug, title } = record;
  const data = { slug, title, owner };
  if (collection === 'entries') {
    if (!validId(categoryId)) throw new Error('Missing synthetic category');
    Object.assign(data, {
      kind: 'post',
      categories: [categoryId],
      body: [],
      summary: null,
      publicationDate: null,
      sourceDate: null,
      sourceModified: null,
      cover: null,
    });
  }
  return {
    id: collection + ':synthetic-provenance/' + slug,
    collection,
    lookup: { field: 'slug', value: slug },
    operationFingerprint: fingerprint({
      version: 1,
      record,
      owner,
      categoryId: collection === 'entries' ? categoryId : null,
    }),
    dataFingerprint: fingerprint(data),
    data,
  };
}

async function lookup(payload, collection, field, value, req) {
  const result = await payload.find({
    collection,
    where: { [field]: { equals: value } },
    depth: 0,
    limit: 2,
    overrideAccess: true,
    ...(collection === provenanceCollection ? {} : { draft: true }),
    ...(req ? { req } : {}),
  });
  if (
    !Array.isArray(result.docs) ||
    result.docs.length !== result.totalDocs ||
    result.docs.length > 1
  )
    throw new Error('Ambiguous synthetic provenance lookup');
  return result.docs;
}

async function inspect(payload, expected, req) {
  const docs = await lookup(payload, expected.collection, 'slug', expected.lookup.value, req);
  const rows = await lookup(payload, provenanceCollection, 'logicalKey', expected.id, req);
  const normalized = docs.map((doc) => ({
    id: doc.id,
    status: doc._status,
    lookupValue: doc.slug,
    projectedData: project(doc, expected.collection),
  }));
  const provenance = rows.map((row) => ({
    id: row.logicalKey,
    collection: row.contentCollection,
    documentId: row.documentId,
    operationFingerprint: row.operationFingerprint,
    dataFingerprint: row.dataFingerprint,
  }));
  const state = classifyManagedDraft(expected, normalized, provenance);
  if (state === 'same-candidate') {
    const key = physical(expected.collection, docs[0].id);
    const reverse = await lookup(payload, provenanceCollection, 'physicalKey', key, req);
    if (
      !validId(rows[0].id) ||
      rows[0].physicalKey !== key ||
      reverse.length !== 1 ||
      reverse[0].id !== rows[0].id
    )
      throw new Error('Synthetic provenance reverse identity conflict');
  }
  return { state, doc: docs[0], row: rows[0] };
}

// Only fixed synthetic records, never an institutional batch or an arbitrary caller payload.
export async function runProvenanceProof(payload, owner, { failAfter = null } = {}) {
  if (!validId(owner) || ![null, 'document', 'provenance', 'batch'].includes(failAfter))
    throw new Error('Invalid synthetic provenance request');
  const tx = await payload.db.beginTransaction();
  if (tx == null) throw new Error('Transactions required');
  const req = { transactionID: tx };
  const verified = [];
  let categoryId;
  let created = 0;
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
      actor.email !== 'import-provenance-proof@example.invalid' ||
      actor.role !== 'author' ||
      actor.status !== 'active'
    )
      throw new Error('Synthetic provenance owner mismatch');
    for (const record of fixture) {
      const expected = expectedFor(record, owner, categoryId);
      let result = await inspect(payload, expected, req);
      if (result.state === 'create-candidate') {
        const doc = await payload.create({
          collection: expected.collection,
          draft: true,
          depth: 0,
          overrideAccess: true,
          req,
          data: { ...expected.data, _status: 'draft' },
        });
        if (
          !validId(doc.id) ||
          doc._status !== 'draft' ||
          fingerprint(project(doc, expected.collection)) !== expected.dataFingerprint
        )
          throw new Error('Synthetic document mismatch');
        if (failAfter === 'document') throw new Error('Injected provenance proof failure');
        await payload.create({
          collection: provenanceCollection,
          depth: 0,
          overrideAccess: true,
          req,
          data: {
            logicalKey: expected.id,
            physicalKey: physical(expected.collection, doc.id),
            contentCollection: expected.collection,
            documentId: doc.id,
            operationFingerprint: expected.operationFingerprint,
            dataFingerprint: expected.dataFingerprint,
          },
        });
        if (failAfter === 'provenance') throw new Error('Injected provenance proof failure');
        result = await inspect(payload, expected, req);
        if (result.state !== 'same-candidate' || result.doc.id !== doc.id)
          throw new Error('Synthetic provenance creation mismatch');
        created++;
      }
      if (result.state !== 'same-candidate')
        throw new Error('Synthetic provenance conflict: ' + result.state);
      if (record.collection === 'categories') categoryId = result.doc.id;
      verified.push({ expected, docId: result.doc.id, rowId: result.row.id });
    }
    if (failAfter === 'batch') throw new Error('Injected provenance proof failure');
  } catch (error) {
    try {
      await payload.db.rollbackTransaction(tx);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'Provenance rollback unknown');
    }
    throw error;
  }
  try {
    await payload.db.commitTransaction(tx);
  } catch (error) {
    try {
      await payload.db.rollbackTransaction(tx);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Provenance commit unknown; cleanup failed');
    }
    throw new Error('Provenance commit unknown; reconcile before retry', { cause: error });
  }
  try {
    for (const item of verified) {
      const result = await inspect(payload, item.expected);
      if (
        result.state !== 'same-candidate' ||
        result.doc.id !== item.docId ||
        result.row.id !== item.rowId
      )
        throw new Error('Persisted provenance mismatch');
    }
  } catch (error) {
    throw new Error('Provenance commit not independently confirmed; reconcile before retry', {
      cause: error,
    });
  }
  return { created, unchanged: fixture.length - created, verified: verified.length };
}
