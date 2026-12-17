import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from './canonical-fingerprint.mts';
import { reviewBody } from './payload-contract-validation.mts';
import { proposePersistentIdentities } from './persistent-identities.mts';
import { compileInstitutionalBatch } from './institutional-import.mts';
import { buildImportPreflight } from './import-preflight.mts';

function fixture() {
  const slug = { name: 'slug', type: 'text', validate: (value) => /^[a-z0-9-]+$/.test(value) };
  const title = { name: 'title', type: 'text' };
  const bodyField = {
    name: 'body',
    type: 'blocks',
    blocks: [{ slug: 'image', fields: [{ name: 'caption', type: 'text' }] }],
  };
  const collections = [
    { slug: 'entries', fields: [slug, title, bodyField] },
    { slug: 'people', fields: [slug, title] },
    { slug: 'media', fields: [title], upload: { mimeTypes: ['image/png'] } },
    ...Array.from({ length: 7 }, (_, index) => ({ slug: `other-${index}`, fields: [] })),
  ];
  const key = 'web/public/test.gif';
  const file = {
    filename: key,
    sha256: 'a'.repeat(64),
    bytes: 20,
    mime: 'image/gif',
    integrityPassed: true,
    cmsCompatible: false,
    rights: 'unverified',
  };
  const plan = {
    readyForImport: false,
    summary: { errors: 0 },
    records: [
      { collection: 'entries', key: 'news', source: 'news', identityStatus: 'stable-source', data: { title: 'News' } },
      { collection: 'people', key: 'person', source: 'person', identityStatus: 'derived', data: { title: '!!!' } },
      { collection: 'media', key, source: key, identityStatus: 'derived', data: { sourcePath: key, sha256: file.sha256, mime: file.mime, rights: file.rights } },
    ],
  };
  const records = plan.records.map((record) => ({
    id: `${record.collection}:${record.key}`,
    source: record.source,
    candidateFields: record.collection === 'entries' ? { slug: record.key, title: 'News' } : {},
    relations: [],
    body: record.collection === 'entries'
      ? reviewBody(bodyField, [{ source: 'news:0', data: { blockType: 'image', caption: 'Example' }, mediaRef: '/test.gif' }], new Set([key]))
      : null,
    pending: [],
    blockers: ['not-authorized-for-write'],
    fieldIssues: [],
  }));
  const contract = {
    readyForImport: false,
    summary: { fieldIssues: 0, blocked: records.length },
    schemaFingerprint: fingerprint('schema'),
    identityFingerprint: fingerprint(plan),
    contractFingerprint: fingerprint(records),
    records,
    unresolved: [],
    deferred: [],
    globalBlockers: [],
  };
  const identities = proposePersistentIdentities(plan, contract, collections, {
    integrityPassed: true,
    readyForImport: false,
    files: [file],
  });
  return { contract, identities, collections, key };
}

test('real contracts preserve blocked null identities and nested media dependencies', () => {
  const { contract, identities, collections, key } = fixture();
  const batch = compileInstitutionalBatch(contract, identities, collections);
  const report = buildImportPreflight(batch, identities);
  assert.equal(batch.readyForImport, false);
  assert.equal(report.readyForImport, false);
  assert.equal(report.summary.authorized, 0);
  assert.equal(report.summary.blocked, 3);
  assert.equal(report.summary.incompatibleMedia, 1);
  const media = batch.operations.find((op) => op.collection === 'media');
  const person = batch.operations.find((op) => op.collection === 'people');
  const entry = batch.operations.find((op) => op.collection === 'entries');
  assert.equal(media.lookup.value, null);
  assert.equal(person.lookup.value, null);
  assert.deepEqual(entry.dependencies, [`media:${key}`]);
  assert.deepEqual(entry.body[0].fields, { blockType: 'image', caption: 'Example' });
  assert.equal(entry.body[0].mediaTarget, `media:${key}`);
  assert.ok(report.records.find((row) => row.id === entry.id).affectedReasons.includes('identity:missing-lookup'));
});

test('missing or malformed lookup fails compilation even with a matching fingerprint', () => {
  for (const value of [undefined, 42, '', 'x'.repeat(601)]) {
    const { contract, identities, collections } = fixture();
    identities.proposals.find((item) => item.kind === 'proposed-slug').proposedSlug = value;
    identities.proposalFingerprint = fingerprint(identities.proposals);
    assert.throws(() => compileInstitutionalBatch(contract, identities, collections), /Invalid lookup proposal/);
  }
});

test('malformed media metadata fails compilation even with a matching fingerprint', () => {
  for (const [field, value] of [['byteDigest', undefined], ['byteDigest', 'bad'], ['bytes', 0], ['bytes', 1.5], ['bytes', Infinity], ['mime', undefined], ['mime', '']]) {
    const { contract, identities, collections } = fixture();
    identities.proposals.find((item) => item.kind === 'media')[field] = value;
    identities.proposalFingerprint = fingerprint(identities.proposals);
    assert.throws(() => compileInstitutionalBatch(contract, identities, collections), /Invalid media proposal evidence/);
  }
});
