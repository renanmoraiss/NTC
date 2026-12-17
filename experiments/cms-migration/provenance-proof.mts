import { fingerprint } from './canonical-fingerprint.mts';
import { classifyManagedDraft } from './institutional-import.mts';

type Row = Record<string, unknown>;
type Transaction = string | number;
type Request = { transactionID: Transaction };
type Collection = 'categories' | 'entries';
type Fixture = { collection: Collection; slug: string; title: string };
type Expected = Parameters<typeof classifyManagedDraft>[0] & { data: Row };
type Query = {
  collection: string;
  depth: 0;
  overrideAccess: true;
  req?: Request;
};
type PayloadPort = {
  db: {
    beginTransaction: () => Promise<Transaction | null | undefined>;
    rollbackTransaction: (tx: Transaction) => Promise<unknown>;
    commitTransaction: (tx: Transaction) => Promise<unknown>;
  };
  find: (query: Query & {
    where: Record<string, { equals: string }>;
    limit: 2;
    draft?: true;
  }) => Promise<{ docs: Row[]; totalDocs: number }>;
  findByID: (query: Query & { id: number }) => Promise<Row>;
  create: (query: Query & { data: Row; draft?: true }) => Promise<Row>;
};
type Verified = { expected: Expected; docId: number; rowId: number };
type State = ReturnType<typeof classifyManagedDraft>;
type Inspection =
  | { state: 'same-candidate'; doc: Row & { id: number }; row: Row & { id: number } }
  | { state: Exclude<State, 'same-candidate'> };

export const provenanceCollection = 'import-provenance';
const deny = () => false;
const hex = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const validId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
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
  const text = (name: string, maxLength: number, unique = false) => ({
    name,
    type: 'text' as const,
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
        type: 'select' as const,
        required: true,
        options: [...collections],
        access: immutable,
      },
      {
        name: 'documentId',
        type: 'number' as const,
        required: true,
        min: 1,
        validate: (value: unknown) => validId(value) || 'Invalid document ID',
        access: immutable,
      },
      ...['operationFingerprint', 'dataFingerprint'].map((name) => ({
        ...text(name, 64),
        validate: (value: unknown) => hex(value) || 'Invalid fingerprint',
      })),
    ],
  };
}

const physical = (collection: string, id: number) => collection + ':' + id;
const relationId = (value: unknown): unknown =>
  value && typeof value === 'object' ? Reflect.get(value, 'id') : value;
const optional = (value: unknown) => (value == null ? null : value);
const list = (value: unknown) => (value == null ? [] : value);
const fixture: readonly Fixture[] = [
  {
    collection: 'categories',
    slug: 'import-provenance-proof-category',
    title: 'Synthetic category',
  },
  { collection: 'entries', slug: 'import-provenance-proof-entry', title: 'Synthetic entry' },
];

function project(doc: Row, collection: string) {
  const data: Row = { slug: doc.slug, title: doc.title, owner: relationId(doc.owner) };
  if (collection === 'entries') {
    const categories = list(doc.categories);
    if (!Array.isArray(categories)) throw new Error('Invalid synthetic categories');
    Object.assign(data, {
      kind: doc.kind,
      categories: categories.map(relationId),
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

function expectedFor(record: Fixture, owner: number, categoryId: number | undefined): Expected {
  const { collection, slug, title } = record;
  const data: Row = { slug, title, owner };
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

async function lookup(
  payload: PayloadPort,
  collection: string,
  field: string,
  value: string,
  req?: Request,
) {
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

async function inspect(payload: PayloadPort, expected: Expected, req?: Request): Promise<Inspection> {
  if (typeof expected.lookup.value !== 'string') throw new Error('Invalid synthetic lookup');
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
    const [doc] = docs;
    const [row] = rows;
    if (!doc || !row || !validId(doc.id) || !validId(row.id))
      throw new Error('Synthetic provenance reverse identity conflict');
    const key = physical(expected.collection, doc.id);
    const reverse = await lookup(payload, provenanceCollection, 'physicalKey', key, req);
    if (
      row.physicalKey !== key ||
      reverse.length !== 1 ||
      reverse[0]?.id !== row.id
    )
      throw new Error('Synthetic provenance reverse identity conflict');
    return { state, doc: { ...doc, id: doc.id }, row: { ...row, id: row.id } };
  }
  return { state };
}

// Only fixed synthetic records, never an institutional batch or an arbitrary caller payload.
export async function runProvenanceProof(
  payload: PayloadPort,
  owner: unknown,
  { failAfter = null }: { failAfter?: 'document' | 'provenance' | 'batch' | null } = {},
) {
  if (!validId(owner) || ![null, 'document', 'provenance', 'batch'].includes(failAfter))
    throw new Error('Invalid synthetic provenance request');
  const tx = await payload.db.beginTransaction();
  if (tx == null) throw new Error('Transactions required');
  const req = { transactionID: tx };
  const verified: Verified[] = [];
  let categoryId: number | undefined;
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
