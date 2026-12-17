import assert from 'node:assert/strict';
import test from 'node:test';
import { parseImportReviewIntent } from './import-review-intent.mts';

const fixture = () => ({
  batchFingerprint: 'a'.repeat(64),
  decision: 'approve',
  records: [{ id: 'entries:fixture', candidateFingerprint: 'b'.repeat(64) }],
});

test('copies valid review intent without granting authority', () => {
  for (const decision of ['approve', 'reject']) {
    const input = { ...fixture(), decision };
    const parsed = parseImportReviewIntent(input);
    assert.deepEqual(parsed, input);
    assert.notEqual(parsed.records, input.records);
    assert.notEqual(parsed.records[0], input.records[0]);
    assert.equal(Object.hasOwn(parsed, 'authorized'), false);
  }
});

test('rejects invalid shape, decision, fingerprints and injected fields', () => {
  for (const patch of [
    { decision: 'publish' },
    { batchFingerprint: 'A'.repeat(64) },
    { authorized: 1 },
    { records: [] },
    { records: Array(1001).fill(fixture().records[0]) },
    { records: [{ id: '', candidateFingerprint: 'b'.repeat(64) }] },
    { records: [{ id: 'x'.repeat(601), candidateFingerprint: 'b'.repeat(64) }] },
    { records: [{ ...fixture().records[0], owner: 1 }] },
    { records: [{ ...fixture().records[0], candidateFingerprint: 'bad' }] },
    { records: [fixture().records[0], fixture().records[0]] },
  ]) {
    assert.equal(parseImportReviewIntent({ ...fixture(), ...patch }), null);
  }
  for (const input of [null, [], Object.assign(Object.create(null), fixture())]) {
    assert.equal(parseImportReviewIntent(input), null);
  }
});

test('rejects sparse arrays and accessors without invoking getters', () => {
  const accessor = () => {
    throw new Error('getter invoked');
  };
  const input = fixture();
  Object.defineProperty(input, 'decision', { get: accessor });
  assert.equal(parseImportReviewIntent(input), null);
  const record = fixture().records[0];
  Object.defineProperty(record, 'id', { get: accessor });
  assert.equal(parseImportReviewIntent({ ...fixture(), records: [record] }), null);
  const records = fixture().records;
  Object.defineProperty(records, '0', { get: accessor });
  assert.equal(parseImportReviewIntent({ ...fixture(), records }), null);
  assert.equal(parseImportReviewIntent({ ...fixture(), records: Array(1) }), null);
});
