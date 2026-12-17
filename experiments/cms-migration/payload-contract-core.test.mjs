import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from './canonical-fingerprint.mts';
import { buildPayloadContractCore } from './payload-contract-core.mts';
import * as legacy from './payload-contract.mjs';
import * as typed from './payload-contract.mts';
import { reviewIdentityGraph } from './identity-graph.mts';

const owner = { name: 'owner', type: 'relationship', required: true };
const slug = { name: 'slug', type: 'text', required: true };
const title = { name: 'title', type: 'text', required: true };
const schema = [
  { slug: 'publications', fields: [owner, slug, title, { name: 'year', type: 'number' }] },
  { slug: 'media', fields: [owner, title, { name: 'sourcePath', type: 'text' }, { name: 'sourceDigest', type: 'text' }, { name: 'rights', type: 'select', options: ['unverified', 'authorized'] }], upload: { mimeTypes: ['image/png'] } },
  { slug: 'entries', fields: [owner, slug, title, { name: 'kind', type: 'select', options: ['page', 'post'] }, { name: 'body', type: 'blocks', blocks: [{ slug: 'image', fields: [{ name: 'alt', type: 'text', required: true }] }] }] },
  ...['categories', 'laboratories', 'equipment', 'people', 'partners', 'projects', 'services'].map(
    (name) => ({ slug: name, fields: [owner, slug, title] }),
  ),
];
const record = (collection, key, data, identityStatus = 'stable-source') => ({
  collection, key, source: 'fixture', data, identityStatus, relations: [], blockers: ['owner-not-resolved'],
});
const plan = (records) => ({
  readyForImport: false, summary: { errors: 0 }, records, unresolved: [], deferred: [], globalBlockers: ['mandatory-ci-pending'],
});
// Only the isolated core uses a synthetic graph dependency. The historical adapter
// and its existing integration tests still call the actual identity graph reviewer.
const graph = (records) => ({ issues: [], blocked: records.map((item) => item.collection + ':' + item.key) });
const build = (input, pages = [], posts = [], manifest = [], review = graph) =>
  buildPayloadContractCore(input, schema, { pages }, { posts }, manifest, review);

test('keeps metadata outside candidates and retains deterministic review fingerprints', () => {
  const input = plan([record('publications', 'number/1', { title: 'Fixture', year: 2020, authors: [{ name: 'Author' }] }, 'review-required')]);
  const before = structuredClone(input);
  const result = build(input);
  assert.deepEqual(result.records[0].candidateFields, { title: 'Fixture', year: 2020 });
  assert.deepEqual(result.records[0].reviewMetadata, { authors: [{ name: 'Author' }] });
  assert.deepEqual(result.records[0].pending, ['owner', 'slug']);
  assert.equal(result.readyForImport, false);
  assert.equal(result.identityFingerprint, fingerprint(input));
  assert.equal(result.contractFingerprint, fingerprint(result.records));
  assert.deepEqual(build(input), result);
  assert.deepEqual(input, before);
});

test('preserves manifest evidence and refuses unproven rights and protected fields', () => {
  const key = 'web/public/images/fixture.png';
  const input = plan([record('media', key, { sourcePath: key, rights: 'authorized', owner: 7, sha256: 'b'.repeat(64) }, 'review-required')]);
  const result = build(input, [], [], [{ filename: key, gitSha: 'a'.repeat(40) }]);
  assert.equal(result.records[0].candidateFields.sourceDigest, 'a'.repeat(40));
  assert.equal(result.records[0].reviewMetadata.sha256, 'b'.repeat(64));
  assert.equal(Object.hasOwn(result.records[0].candidateFields, 'rights'), false);
  assert.equal(Object.hasOwn(result.records[0].candidateFields, 'owner'), false);
  assert.equal(result.summary.fieldIssues, 2);
  assert.throws(() => build(input), /Media source missing/);
});

test('resolves page and post body projections without granting write access', () => {
  const key = 'web/public/images/fixture.png';
  const image = { source: 'nodes/0', data: { blockType: 'image', alt: 'Fixture' }, mediaRef: '/images/fixture.png' };
  const input = plan([record('entries', 'page-fixture', { title: 'Page', kind: 'page' }), record('entries', 'post-fixture', { title: 'Post', kind: 'post' }), record('media', key, { sourcePath: key, rights: 'unverified' }, 'review-required')]);
  const result = build(input, [{ slug: 'page-fixture', blocks: [image] }], [{ slug: 'post-fixture', body: { review: { blocks: [image] } } }], [{ filename: key, sha256: 'a'.repeat(64) }]);
  assert.equal(result.summary.bodyBlocks, 2);
  assert.equal(result.summary.blocked, 3);
  assert.equal(result.records[0].body.candidates[0].relations[0].key, key);
  assert.ok(result.records[1].pending.includes('publication-date-and-summary'));
  assert.ok(result.records.every((item) => item.blockers.includes('not-authorized-for-write')));
  assert.equal(result.readyForImport, false);
});

test('rejects invalid graph, authorized plan and duplicate source evidence', () => {
  const input = plan([record('publications', 'fixture', { title: 'Fixture' })]);
  assert.throws(() => build({ ...input, readyForImport: true }), /Invalid identity plan/);
  assert.throws(() => build(input, [], [], [], () => ({ issues: [{}], blocked: [] })), /Identity review/);
  assert.throws(() => build(input, [], [], [{ filename: 'same' }, { filename: 'same' }]), /Duplicate manifest/);
  assert.throws(() => build(input, [{ slug: 'same' }, { slug: 'same' }]), /Duplicate editorial/);
});

test('typed adapter and legacy facade retain exports and actual graph semantics', () => {
  assert.equal(legacy.buildPayloadContract, typed.buildPayloadContract);
  assert.equal(legacy.fingerprint, typed.fingerprint);
  assert.equal(legacy.reviewBody, typed.reviewBody);
  const input = plan([record('publications', 'fixture', { title: 'Fixture' })]);
  const expected = build(input, [], [], [], reviewIdentityGraph);
  assert.deepEqual(typed.buildPayloadContract(input, schema, { pages: [] }, { posts: [] }, []), expected);
  assert.equal(expected.readyForImport, false);
  assert.equal(expected.summary.blocked, 1);
  const invalid = plan([record('publications', 'fixture', { title: 'Fixture' })]);
  invalid.records[0].relations.push({ field: 'people', collection: 'people', key: 'missing' });
  assert.throws(
    () => typed.buildPayloadContract(invalid, schema, { pages: [] }, { posts: [] }, []),
    /Identity review must remain blocked/,
  );
});
