import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeField, validScalar, reviewBody } from './payload-contract-validation.mts';

const body = {
  name: 'body',
  type: 'blocks',
  maxRows: 2,
  blocks: [
    { slug: 'image', fields: [{ name: 'alt', type: 'text', required: true }, { name: 'media', type: 'upload', required: true }] },
    { slug: 'paragraph', fields: [{ name: 'runs', type: 'array', minRows: 1, maxRows: 2, required: true, fields: [
      { name: 'text', type: 'textarea', required: true },
      { name: 'format', type: 'select', options: ['plain', 'strong'], required: true },
      { name: 'href', type: 'text', validate: (value) => typeof value === 'string' && value.startsWith('/') },
    ] }] },
  ],
};
const image = { source: 'nodes/0', data: { blockType: 'image', alt: 'Fixture' }, mediaRef: '/images/fixture.png' };
const media = new Set(['web/public/images/fixture.png']);

test('schema description retains fingerprint-relevant keys, not callbacks', () => {
  assert.deepEqual(describeField({ name: 'year', type: 'number', min: 1800, max: 2100, validate: () => true }), {
    name: 'year', type: 'number', required: false, min: 1800, max: 2100,
  });
  assert.deepEqual(describeField(body).blocks[0].fields[1], { name: 'media', type: 'upload', required: true });
});

test('scalar validation retains historical text, select and number rules', () => {
  const text = { name: 'title', type: 'text', maxLength: 4 };
  assert.equal(validScalar(text, ' a '), true);
  for (const value of ['', ' ', '12345', 1, null]) assert.equal(validScalar(text, value), false);
  const number = { name: 'year', type: 'number', min: 1800, max: 2100 };
  for (const value of [1799, 2101, 1800.5, '1800', null]) assert.equal(validScalar(number, value), false);
  assert.equal(validScalar(number, 1800), true);
  assert.equal(validScalar({ name: 'kind', type: 'select', options: ['page'] }, 'post'), false);
  assert.equal(validScalar({ name: 'owner', type: 'relationship' }, 1), false);
});

test('image candidates preserve symbolic identity and reject injected physical IDs', () => {
  const before = structuredClone(image);
  const result = reviewBody(body, [image], media);
  assert.deepEqual(result, { candidates: [{ index: 0, source: 'nodes/0', fields: { alt: 'Fixture', blockType: 'image' }, relations: [{ field: 'media', collection: 'media', key: 'web/public/images/fixture.png' }] }], issues: [] });
  assert.deepEqual(image, before);
  assert.equal(reviewBody(body, [image], new Set()).candidates.length, 0);
  assert.equal(reviewBody(body, [{ ...image, mediaRef: null }], new Set([null])).candidates.length, 0);
  assert.equal(reviewBody(body, [{ ...image, data: { ...image.data, media: 7 } }], media).candidates.length, 0);
});

test('recursive validation detects invalid links, missing fields and block limits', () => {
  const result = reviewBody(body, [
    { source: 'a', data: { blockType: 'paragraph', runs: [{ text: 'Fixture', format: 'plain', href: 'javascript:alert(1)' }] } },
    { source: 'b', data: { blockType: 'html', html: '<script>' } },
    { source: 'c', data: { blockType: 'paragraph', runs: [{}] } },
  ], media);
  assert.deepEqual(result.candidates, []);
  assert.deepEqual(result.issues.map(({ code }) => code), ['block-limit', 'invalid-value', 'unknown-block', 'required-field-missing', 'required-field-missing']);
});
