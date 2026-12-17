import assert from 'node:assert/strict';
import test from 'node:test';
import { composeContentBoundary } from './content-model.mts';
import { createNativeMfaBoundary } from '../cms-identity/native-mfa-boundary.mts';

const slugs = [
  'users', 'entries', 'categories', 'laboratories', 'equipment', 'people',
  'publications', 'partners', 'projects', 'services', 'media',
];

test('composition keeps the unique native identity and closed content model', () => {
  const identity = createNativeMfaBoundary();
  const boundary = composeContentBoundary(identity);
  assert.deepEqual(boundary.collections.map(({ slug }) => slug), slugs);
  assert.deepEqual(boundary.collections.filter(({ auth }) => auth).map(({ slug }) => slug), ['users']);
  assert.equal(boundary.collections[0], identity.collections[0]);
  assert.equal(boundary.admin, identity.admin);
  assert.equal(boundary.graphQL, identity.graphQL);
  assert.equal(boundary.admin.disable, true);
  assert.equal(boundary.graphQL.disable, true);
  assert.equal(identity.collections.length, 1);
  for (const collection of boundary.collections) {
    assert.equal(collection.endpoints, false);
    for (const deny of Object.values(collection.access)) assert.equal(deny(), false);
  }
});

test('fresh composition preserves protected ownership and independent content fields', () => {
  const first = composeContentBoundary(createNativeMfaBoundary());
  first.collections[1].fields[0].required = false;
  first.collections.pop();
  const second = composeContentBoundary(createNativeMfaBoundary());
  assert.equal(second.collections.length, 11);
  for (const collection of second.collections.slice(1)) {
    const owner = collection.fields[0];
    assert.equal(owner.name, 'owner');
    assert.equal(owner.relationTo, 'users');
    assert.equal(owner.required, true);
    assert.equal(owner.access.update(), false);
    assert.deepEqual(collection.versions, { drafts: true, maxPerDoc: 10 });
  }
  assert.equal(second.collections.at(-1).upload.disableLocalStorage, true);
});
