import assert from 'node:assert/strict';
import test from 'node:test';
import { createContentCollections } from './content-model-core.mts';

test('content collections remain closed with stable ownership and version policy', () => {
  const collections = createContentCollections();
  assert.deepEqual(collections.map((item) => item.slug), [
    'entries', 'categories', 'laboratories', 'equipment', 'people',
    'publications', 'partners', 'projects', 'services', 'media',
  ]);
  for (const collection of collections) {
    assert.equal(collection.endpoints, false);
    assert.deepEqual(collection.versions, { drafts: true, maxPerDoc: 10 });
    for (const deny of Object.values(collection.access)) assert.equal(deny(), false);
    const owner = collection.fields[0];
    assert.equal(owner.name, 'owner');
    assert.equal(owner.relationTo, 'users');
    assert.equal(owner.required, true);
    assert.equal(owner.hasMany, false);
    assert.equal(owner.access.create(), false);
    assert.equal(owner.access.update(), false);
  }
});

test('semantic fields preserve relationships, limits, validation and private media', () => {
  const collections = createContentCollections();
  const known = new Set(['users', ...collections.map((item) => item.slug)]);
  function visit(fields) {
    for (const field of fields) {
      assert.ok(!['json', 'richText', 'code'].includes(field.type));
      if (field.relationTo) assert.ok(known.has(field.relationTo));
      if (field.fields) visit(field.fields);
      for (const block of field.blocks ?? []) visit(block.fields);
    }
  }
  for (const collection of collections) visit(collection.fields);
  const entries = collections[0];
  const slug = entries.fields.find((field) => field.name === 'slug');
  assert.equal(slug.validate('quem-somos'), true);
  assert.notEqual(slug.validate('api'), true);
  const body = entries.fields.find((field) => field.name === 'body');
  assert.equal(body.maxRows, 200);
  assert.deepEqual(body.blocks.map((block) => block.slug), ['paragraph', 'heading', 'list', 'image']);
  const href = body.blocks[0].fields[0].fields.find((field) => field.name === 'href');
  assert.equal(href.validate('/quem-somos/'), true);
  assert.notEqual(href.validate('javascript:alert(1)'), true);
  assert.deepEqual(collections.at(-1).upload, {
    staticDir: 'private-model-media',
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    pasteURL: false, bulkUpload: false, filesRequiredOnCreate: true, disableLocalStorage: true,
  });
});

test('each factory call returns independent nested fields and upload options', () => {
  const first = createContentCollections();
  first[0].fields[0].required = false;
  first.at(-1).upload.mimeTypes.pop();
  first[0].fields.find((field) => field.name === 'body').blocks.pop();
  const second = createContentCollections();
  assert.equal(second[0].fields[0].required, true);
  assert.equal(second.at(-1).upload.mimeTypes.length, 3);
  assert.equal(second[0].fields.find((field) => field.name === 'body').blocks.length, 4);
});
