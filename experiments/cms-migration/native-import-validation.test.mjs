import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from './canonical-fingerprint.mts';
import { prepareReviewedBatch, resolveData } from './native-import-validation.mts';

const digest = 'a'.repeat(64);
const names = ['categories', 'entries', 'services', 'laboratories', 'equipment', 'people', 'partners', 'publications', 'projects', 'media'];
function fixture() {
  const definitions = names.map((slug) => ({
    slug,
    fields: [
      { name: 'slug', type: 'text' },
      { name: 'title', type: 'text' },
      { name: 'owner', type: 'relationship', relationTo: 'users' },
      ...(slug === 'entries' ? [
        { name: 'categories', type: 'relationship', relationTo: 'categories', hasMany: true },
        { name: 'body', type: 'blocks', blocks: [{ slug: 'image' }] },
      ] : []),
      ...(slug === 'media' ? [{ name: 'sourcePath', type: 'text' }, { name: 'rights', type: 'select' }] : []),
    ],
  }));
  const record = (collection, slug) => ({
    id: collection + ':' + slug, collection, lookup: { field: 'slug', value: slug },
    fields: { slug, title: slug }, bindings: [], body: null, media: null,
    sourceFingerprint: digest, candidateFingerprint: digest,
  });
  const category = record('categories', 'category');
  const entry = record('entries', 'entry');
  entry.bindings.push({ field: 'categories', many: true, targets: [category.id] });
  return { definitions, records: [category, entry] };
}
const prepare = (f, expected = () => {}, options = {}) => prepareReviewedBatch(f.definitions, f.records, 1, options, expected);

test('clones reviewed records and resolves ordered dependencies before writes', () => {
  const f = fixture();
  const before = structuredClone(f);
  const data = [];
  const records = prepare(f, (record, value, id, file) => data.push({ record, value, id, file }));
  assert.deepEqual(f, before);
  assert.deepEqual(records, f.records);
  assert.notEqual(records[0], f.records[0]);
  assert.deepEqual(data[1].value, { slug: 'entry', title: 'entry', owner: 1, categories: [1] });
  assert.deepEqual(resolveData(records[1], 7, new Map([['categories:category', 55]])).categories, [55]);
  assert.throws(() => resolveData(records[1], 7, new Map()), /Missing migration dependency/);
});

test('rejects duplicate, forward, missing or malformed relationship evidence', () => {
  for (const change of [
    (f) => f.records.push(f.records[0]),
    (f) => f.records.reverse(),
    (f) => { f.records[1].bindings[0].targets = ['categories:missing']; },
    (f) => { delete f.definitions[1].fields.find((field) => field.name === 'categories').relationTo; },
    (f) => { f.records[1].bindings[0].many = false; },
  ]) {
    const f = fixture();
    change(f);
    assert.throws(() => prepare(f), /Invalid reviewed migration data/);
  }
});

test('rejects unreviewed fields, sparse batches and unauthorized ownership fields', () => {
  for (const change of [
    (f) => { f.records[0].unexpected = true; },
    (f) => { f.records[0].fields.owner = 3; },
    (f) => { delete f.records[0]; },
    (f) => { f.records[0].sourceFingerprint = 'bad'; },
  ]) {
    const f = fixture();
    change(f);
    assert.throws(() => prepare(f), /Invalid reviewed migration data/);
  }
});

test('media requires reviewed rights, identity, dependencies and available storage adapters', () => {
  const f = fixture();
  const sourcePath = 'web/public/images/fixture.png';
  const media = {
    id: 'media:fixture', collection: 'media',
    lookup: { field: 'filename', value: 'ntc-' + fingerprint(sourcePath) + '-' + digest + '.png' },
    fields: { sourcePath, rights: 'authorized' }, bindings: [], body: null,
    media: { sha256: digest, bytes: 20, mime: 'image/png' },
    sourceFingerprint: digest, candidateFingerprint: digest,
  };
  f.records.unshift(media);
  f.records[2].body = [{ fields: { blockType: 'image' }, mediaTarget: media.id }];
  const options = { readMedia() {}, storageDir: '/unused', sharp() {} };
  let projected;
  const records = prepare(f, (record, data) => { if (record.collection === 'entries') projected = data; }, options);
  assert.deepEqual(projected.body, [{ blockType: 'image', media: 1 }]);
  assert.equal(records.length, 3);
  assert.throws(() => prepare(f), /Invalid reviewed migration data/);
  media.fields.rights = 'unverified';
  assert.throws(() => prepare(f, () => {}, options), /Media rights or source not reviewed/);
  media.fields.rights = 'authorized';
  media.lookup.value = 'incorrect.png';
  assert.throws(() => prepare(f, () => {}, options), /Invalid reviewed migration data/);
});
