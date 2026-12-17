import assert from 'node:assert/strict';
import test from 'node:test';
import { createContentCollections } from '../cms-content/content-model-core.mts';
import * as draftContract from '../cms-native-next/native-draft-structure-contract.mts';
import { loadContentCollections, loadDraftStructureContract } from './payload-contract-schema.mjs';

test('loader returns the real content definitions without identity or authorization', async () => {
  const collections = await loadContentCollections();
  assert.equal(collections.length, 10);
  assert.deepEqual(JSON.parse(JSON.stringify(collections)), JSON.parse(JSON.stringify(createContentCollections())));
  for (const collection of collections) {
    assert.notEqual(collection.slug, 'users');
    assert.equal(collection.endpoints, false);
    for (const access of Object.values(collection.access)) assert.equal(access(), false);
  }
  const slug = collections[0].fields.find((field) => field.name === 'slug');
  assert.equal(slug.validate('quem-somos'), true);
  assert.notEqual(slug.validate('api'), true);
});

test('parallel loads return independent content definitions and the original draft contract', async () => {
  const [first, draft, second, again] = await Promise.all([
    loadContentCollections(), loadDraftStructureContract(),
    loadContentCollections(), loadDraftStructureContract(),
  ]);
  first[0].fields[0].required = false;
  first.at(-1).upload.mimeTypes.pop();
  assert.equal(second[0].fields[0].required, true);
  assert.equal(second.at(-1).upload.mimeTypes.length, 3);
  assert.equal(draft, draftContract);
  assert.equal(again, draftContract);
  assert.equal(draft.validDraftStructure({ body: [], categories: [] }), true);
  assert.equal(draft.validDraftStructure({ body: [], categories: [0] }), false);
});
