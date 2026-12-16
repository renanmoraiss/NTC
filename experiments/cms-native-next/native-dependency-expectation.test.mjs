import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareDependencyExpectation } from './native-dependency-expectation.mts';
const digest = 'a'.repeat(64);
const blocked = reason => ({ classification: 'blocked', reason, authorized: false });
function fixture() {
  const dependencies = [['categories', 'a', 8], ['categories', 'b', 9], ['media', 'image', 10]].map(([collection, key, id]) => ({
    reviewedRecord: { collection, id: collection + ':' + key, sourceFingerprint: digest, candidateFingerprint: digest },
    expectedDocument: { id, owner: 7, _status: 'draft' },
  }));
  const fields = { title: 'Histórico' };
  const body = [{ fields: { blockType: 'image', caption: null }, mediaTarget: 'media:image' }];
  return { reviewedRecord: { collection: 'entries', id: 'entries:history', fields, body, bindings: [
    { field: 'categories', many: true, targets: ['categories:b', 'categories:a'] },
    { field: 'cover', many: false, targets: ['media:image'] },
  ] }, expectedDocument: { ...fields, id: 42, owner: 7, _status: 'draft', categories: [9, 8], cover: 10,
    body: [{ blockType: 'image', caption: null, media: 10 }] }, dependencies };
}
const inspect = value => prepareDependencyExpectation(value, doc => doc);
test('resolve ordem, identidades independentes e mídia sem conceder autoridade', () => {
  const input = fixture();
  const result = inspect(input);
  assert.equal(result.classification, 'ready');
  assert.equal(result.authorized, false);
  assert.deepEqual(result.logicalKeys, ['categories:a', 'categories:b', 'media:image']);
  assert.deepEqual(result.physicalKeys, ['categories:8', 'categories:9', 'media:10']);
  assert.equal(result.reviewedRecord, input.reviewedRecord);
  assert.equal(result.dependencies[0], input.dependencies[0]);
});
test('rejeita expectativas, proprietários, fingerprints e identidades inválidas', () => {
  assert.deepEqual(inspect(null), blocked('invalid-dependency-expectation'));
  for (const change of [x => { x.expectedDocument.id = '42'; }, x => { x.dependencies[0].expectedDocument.owner = 6; },
    x => { x.dependencies[0].reviewedRecord.sourceFingerprint = 'short'; }, x => { x.dependencies[1].reviewedRecord.id = 'categories:a'; },
    x => { x.dependencies[1].expectedDocument.id = 8; }, x => { x.dependencies[0].expectedDocument._status = 'published'; },
    x => { x.dependencies = x.dependencies.slice(0, 2); }]) {
    const input = fixture(); change(input); assert.deepEqual(inspect(input), blocked('invalid-dependency-expectation'));
  }
});
test('rejeita relações duplicadas, coerções e campos de autoridade injetados', () => {
  for (const change of [x => { x.reviewedRecord.bindings[0].targets = ['categories:a', 'categories:a']; },
    x => { x.reviewedRecord.bindings[0].many = 1; }, x => { x.reviewedRecord.bindings.push(x.reviewedRecord.bindings[0]); },
    x => { x.reviewedRecord.fields.owner = 7; }, x => { x.reviewedRecord.body[0].fields.media = 10; },
    x => { x.reviewedRecord.body[0].mediaTarget = 'categories:a'; }]) {
    const input = fixture(); change(input); assert.deepEqual(inspect(input), blocked('invalid-dependency-expectation'));
  }
});
test('ordem divergente, dependências extras e falha do normalizador bloqueiam', () => {
  const swapped = fixture(); swapped.reviewedRecord.bindings[0].targets.reverse();
  assert.deepEqual(inspect(swapped), blocked('resolved-document-divergence'));
  const extra = fixture(); extra.dependencies.push({ reviewedRecord: { collection: 'categories', id: 'categories:extra', sourceFingerprint: digest, candidateFingerprint: digest }, expectedDocument: { id: 11, owner: 7, _status: 'draft' } });
  assert.deepEqual(inspect(extra), blocked('resolved-document-divergence'));
  assert.deepEqual(prepareDependencyExpectation(fixture(), () => { throw new Error('fixture'); }), blocked('invalid-dependency-expectation'));
});
