import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadContentCollections } from './payload-contract-schema.mjs';
import { fingerprint } from './payload-contract.mjs';
import { compileInstitutionalBatch } from './institutional-import.mjs';
import { projectPersistedDocument } from './persisted-projection.mjs';
import {
  relationOperationFingerprint,
  resolveInstitutionalRelations,
} from './relation-resolution.mjs';
import * as typed from './relation-resolution.mts';

const schema = await loadContentCollections();
const entry = 'entries:fixture';
const cat = 'categories:fixture';
const cat2 = 'categories:second';
const media = 'media:web/public/images/fixture.png';
const record = (id, fields, relations = [], body = null) => ({
  id,
  source: id,
  candidateFields: fields,
  relations,
  body,
  pending: ['owner'],
  blockers: ['not-authorized-for-write'],
  fieldIssues: [],
});
function fixture() {
  const records = [
    record(
      entry,
      { slug: 'fixture', title: 'Entry', kind: 'post' },
      [
        { field: 'categories', collection: 'categories', key: 'second' },
        { field: 'categories', collection: 'categories', key: 'fixture' },
        { field: 'cover', collection: 'media', key: 'web/public/images/fixture.png' },
      ],
      {
        issues: [],
        candidates: [
          {
            index: 0,
            source: 'nodes/0',
            fields: { blockType: 'image', alt: 'Fixture' },
            relations: [
              { field: 'media', collection: 'media', key: 'web/public/images/fixture.png' },
            ],
          },
        ],
      },
    ),
    record(cat, { slug: 'fixture', title: 'Category' }),
    record(cat2, { slug: 'second', title: 'Second' }),
    record(media, { sourcePath: 'web/public/images/fixture.png', rights: 'unverified' }),
  ];
  const contract = {
    readyForImport: false,
    summary: { fieldIssues: 0, blocked: records.length },
    schemaFingerprint: fingerprint('schema'),
    identityFingerprint: fingerprint('identity'),
    contractFingerprint: fingerprint(records),
    records,
    unresolved: [],
    deferred: [],
    globalBlockers: ['mandatory-ci-pending'],
  };
  const proposals = records.map((r) => ({
    id: r.id,
    source: r.source,
    sourceFingerprint: fingerprint(r.source),
    candidateFingerprint: fingerprint(r),
    status: 'pending-review',
    ...(r.id === media
      ? {
          kind: 'media',
          proposedFilename: 'fixture.png',
          byteDigest: 'a'.repeat(64),
          bytes: 20,
          mime: 'image/png',
        }
      : { kind: 'existing-source-slug', proposedSlug: r.candidateFields.slug }),
  }));
  const identities = {
    readyForImport: false,
    summary: { authorized: 0 },
    contractFingerprint: contract.contractFingerprint,
    identityFingerprint: contract.identityFingerprint,
    proposals,
    proposalFingerprint: fingerprint(proposals),
  };
  const batch = compileInstitutionalBatch(contract, identities, schema);
  // Independent synthetic expected projections, not derived from observed documents.
  const expectedMedia = {
    owner: 1,
    title: 'Image',
    alt: 'Fixture',
    credit: null,
    source: null,
    sourcePath: 'web/public/images/fixture.png',
    sourceDigest: null,
    rights: 'unverified',
    filename: 'fixture.png',
    mimeType: 'image/png',
    filesize: 20,
    width: 2,
    height: 3,
    focalX: null,
    focalY: null,
    url: null,
    thumbnailURL: null,
  };
  const make = (logicalKey, id, rowId, expectedData) => {
    const target = batch.operations.find((x) => x.id === logicalKey);
    const document = { ...structuredClone(expectedData), id, _status: 'draft' };
    assert.deepEqual(
      projectPersistedDocument(target.collection, document, schema).projectedData,
      expectedData,
    );
    const row = {
      id: rowId,
      logicalKey,
      physicalKey: `${target.collection}:${id}`,
      contentCollection: target.collection,
      documentId: id,
      operationFingerprint: relationOperationFingerprint(batch, target),
      dataFingerprint: fingerprint(expectedData),
    };
    return {
      logicalKey,
      expectedData,
      documents: [document],
      forwardRows: [row],
      reverseRows: [structuredClone(row)],
    };
  };
  const evidence = [
    make(cat, 7, 100, { owner: 1, slug: 'fixture', title: 'Category' }),
    make(cat2, 8, 101, { owner: 1, slug: 'second', title: 'Second' }),
    make(media, 7, 102, expectedMedia),
  ];
  return { contract, identities, evidence };
}
const resolve = (f, id = entry) =>
  resolveInstitutionalRelations(f.contract, f.identities, schema, id, f.evidence);

test('ordered top-level and nested relations resolve only to verified collection-scoped IDs', () => {
  const f = fixture();
  const before = structuredClone(f);
  const result = resolve(f);
  assert.deepEqual(result.bindings, [
    {
      field: 'categories',
      many: true,
      targets: [
        { logicalKey: cat2, documentId: 8 },
        { logicalKey: cat, documentId: 7 },
      ],
    },
    { field: 'cover', many: false, targets: [{ logicalKey: media, documentId: 7 }] },
  ]);
  assert.deepEqual(result.nestedMedia, [{ index: 0, logicalKey: media, documentId: 7 }]);
  assert.equal(result.readyForImport, false);
  assert.equal(result.authorized, 0);
  assert.deepEqual(f, before);
  assert.deepEqual(resolve(f), result);
});
test('missing evidence returns no partial physical bindings', () => {
  const f = fixture();
  f.evidence.pop();
  const r = resolve(f);
  assert.deepEqual(r.missing, [media]);
  assert.equal(r.state, 'blocked-missing-evidence');
  assert.deepEqual(r.bindings, []);
  assert.deepEqual(r.nestedMedia, []);
});
test('missing, ambiguous or duplicate evidence is refused', () => {
  for (const field of ['documents', 'forwardRows', 'reverseRows']) {
    for (const count of [0, 2]) {
      const f = fixture();
      const item = f.evidence[0];
      item[field] = Array(count).fill(item[field][0]);
      assert.throws(() => resolve(f));
    }
  }
  const f = fixture();
  f.evidence.push(f.evidence[0]);
  assert.throws(() => resolve(f));
});
test('logical, reverse and physical identity substitution is refused', () => {
  for (const [field, value] of [
    ['logicalKey', cat2],
    ['physicalKey', 'categories:999'],
    ['documentId', 999],
    ['contentCollection', 'entries'],
    ['id', 999],
  ]) {
    const f = fixture();
    f.evidence[0].reverseRows[0][field] = value;
    assert.throws(() => resolve(f));
  }
});
test('published, edited or substituted documents are refused', () => {
  for (const patch of [
    { _status: 'published' },
    { title: 'Edited' },
    { id: 9 },
    { slug: 'other' },
  ]) {
    const f = fixture();
    Object.assign(f.evidence[0].documents[0], patch);
    assert.throws(() => resolve(f));
  }
});
test('stale provenance and mismatching independent projection are refused', () => {
  for (const field of ['operationFingerprint', 'dataFingerprint']) {
    const f = fixture();
    for (const row of [...f.evidence[0].forwardRows, ...f.evidence[0].reverseRows])
      row[field] = 'b'.repeat(64);
    assert.throws(() => resolve(f));
  }
  const f = fixture();
  f.evidence[0].expectedData.title = 'Other';
  assert.throws(() => resolve(f));
});
test('same physical ID in one collection cannot resolve two logical keys', () => {
  const f = fixture();
  const item = f.evidence[1];
  item.documents[0].id = 7;
  for (const row of [...item.forwardRows, ...item.reverseRows]) {
    row.documentId = 7;
    row.physicalKey = 'categories:7';
  }
  assert.throws(() => resolve(f));
});
test('unknown operation, unrelated evidence and tampered batch input are refused', () => {
  assert.throws(() => resolve(fixture(), 'entries:unknown'));
  assert.throws(() => resolve(fixture(), cat));
  const f = fixture();
  f.contract.records[0].candidateFields.title = 'Changed';
  assert.throws(() => resolve(f));
});
test('operation without dependencies stays blocked for import even with complete empty resolution', () => {
  const f = fixture();
  f.evidence = [];
  const r = resolve(f, cat);
  assert.equal(r.state, 'relations-resolved-for-review');
  assert.equal(r.authorized, 0);
  assert.equal(r.readyForImport, false);
});

test('legacy facade preserves typed resolver and fingerprint exports', () => {
  assert.equal(resolveInstitutionalRelations, typed.resolveInstitutionalRelations);
  assert.equal(relationOperationFingerprint, typed.relationOperationFingerprint);
  const f = fixture();
  assert.deepEqual(
    typed.resolveInstitutionalRelations(f.contract, f.identities, schema, entry, f.evidence),
    resolve(f),
  );
});
