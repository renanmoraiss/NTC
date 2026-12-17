import assert from 'node:assert/strict';
import test from 'node:test';
import { identityCollections, reviewIdentityGraph, stableSlug } from './identity-graph.mts';

const record = (collection, key, relations = [], blockers = [], identityStatus = 'stable-source') => ({
  collection,
  key,
  relations,
  blockers,
  identityStatus,
});
const relation = (field, collection, key) => ({ field, collection, key });

test('propagates blockers through a deterministic dependency order without mutation', () => {
  const records = [
    record('services', 'service', [relation('page', 'entries', 'page')]),
    record('entries', 'page', [relation('cover', 'media', 'images/a.png')]),
    record('media', 'images/a.png', [], ['rights-review'], 'review-required'),
  ];
  const before = structuredClone(records);
  const result = reviewIdentityGraph(records);
  assert.deepEqual(result, {
    order: ['media:images/a.png', 'entries:page', 'services:service'],
    blocked: ['media:images/a.png', 'entries:page', 'services:service'],
    issues: [],
  });
  assert.deepEqual(reviewIdentityGraph([...records].reverse()), result);
  assert.deepEqual(records, before);
});

test('rejects invalid identities, missing targets, cardinality and inherited fields', () => {
  const result = reviewIdentityGraph([
    record('people', 'a', [relation('portrait', 'media', 'missing')]),
    record('people', 'a'),
    record('media', 'b'),
    record('partners', 'c', [relation('logo', 'media', 'b'), relation('logo', 'media', 'b'), relation('toString', 'media', 'b')]),
    record('unknown', 'd'),
  ]);
  assert.deepEqual(result.issues.map(({ code }) => code), [
    'duplicate-identity', 'invalid-record-contract', 'missing-target', 'invalid-or-duplicate-relation', 'invalid-relation-field',
  ]);
  assert.deepEqual(result.blocked, result.order);
});

test('keeps logical identity scoped by collection and provisional keys blocked', () => {
  const result = reviewIdentityGraph([record('people', 'a'), record('partners', 'a'), record('projects', 'nodes/0', [], [], 'review-required')]);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.blocked, ['projects:nodes/0']);
  assert.equal(identityCollections.length, 10);
  assert.equal(stableSlug('valid-slug'), true);
  assert.equal(stableSlug('nodes/0'), false);
});
