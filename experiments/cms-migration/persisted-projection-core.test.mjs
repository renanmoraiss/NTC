import assert from 'node:assert/strict';
import test from 'node:test';
import { projectPersistedDocument } from './persisted-projection.mts';

const slugs = ['entries', 'categories', 'laboratories', 'equipment', 'people', 'publications', 'partners', 'projects', 'services', 'media'];
const definitions = slugs.map((slug) => ({
  slug,
  fields: [
    { name: 'owner', type: 'relationship', required: true },
    ...(slug === 'media' ? [] : [{ name: 'slug', type: 'text', required: true }]),
    { name: 'title', type: 'text', required: true },
    { name: 'summary', type: 'textarea' },
    { name: 'related', type: 'relationship', hasMany: true },
    { name: 'body', type: 'blocks', blocks: [{ slug: 'image', fields: [{ name: 'media', type: 'upload', required: true }] }] },
    { name: 'date', type: 'date' },
  ],
  ...(slug === 'media' ? { upload: { mimeTypes: ['image/png'] } } : {}),
}));
const base = { id: 10, _status: 'draft', owner: 1, slug: 'fixture', title: 'Title' };
const project = (doc, collection = 'entries', schema = definitions) => projectPersistedDocument(collection, doc, schema);
const denied = /Invalid persisted content projection/;

test('preserves semantic fields and order without mutating the input', () => {
  const doc = { ...base, related: [9, 2], body: [{ id: 'row-1', blockType: 'image', media: 8 }], updatedAt: '2026-12-13T00:00:00.000Z' };
  const before = structuredClone(doc);
  assert.deepEqual(project(doc), {
    id: 10, status: 'draft', lookupValue: 'fixture',
    projectedData: { owner: 1, slug: 'fixture', title: 'Title', summary: null, related: [9, 2], body: [{ blockType: 'image', blockName: null, media: 8 }], date: null },
  });
  assert.deepEqual(doc, before);
  assert.notDeepEqual(project(doc), project({ ...doc, related: [2, 9] }));
  assert.deepEqual(project(doc), project({ ...doc, updatedAt: '2026-12-14T00:00:00.000Z', body: [{ ...doc.body[0], id: 'other-row' }] }));
});

test('refuses invalid document identity, fields and relation values', () => {
  for (const change of [{ id: '10' }, { owner: 0 }, { _status: 'unknown' }, { title: ' ' }, { unknown: true }, { related: [2, 2] }, { related: [{ id: 2 }] }, { related: Array(1) }, { date: '2026-12-13' }, { body: [{ blockType: 'unknown' }] }, { body: [{ blockType: 'image', media: 0 }] }]) {
    assert.throws(() => project({ ...base, ...change }), denied);
  }
  const getter = { ...base };
  Object.defineProperty(getter, 'title', { get: () => { throw new Error('getter invoked'); } });
  assert.throws(() => project(getter), denied);
  assert.throws(() => project(base, 'users'), denied);
  assert.throws(() => project(base, 'entries', definitions.slice(1)), denied);
});

test('validates native media metadata without granting file or publication authority', () => {
  const { slug, ...common } = base;
  const media = { ...common, filename: 'fixture.png', mimeType: 'image/png', filesize: 20, width: 3, height: 4, focalX: 0, focalY: 50.5 };
  const result = project(media, 'media');
  assert.equal(result.lookupValue, 'fixture.png');
  assert.equal(result.projectedData.focalX, 0);
  assert.equal(result.projectedData.thumbnailURL, null);
  assert.equal(Object.hasOwn(result, 'authorized'), false);
  for (const change of [{ filename: '../x.png' }, { mimeType: 'image/gif' }, { filesize: 0 }, { focalX: 101 }, { url: 2 }]) {
    assert.throws(() => project({ ...media, ...change }, 'media'), denied);
  }
});

test('rejects accessor-backed nested values before evaluating them', () => {
  let reads = 0;
  const accessor = (object, key, value) => Object.defineProperty(object, key, {
    enumerable: true,
    get() { reads++; return value; },
  });
  for (const [field, value] of [
    ['related', accessor([2], '0', 2)],
    ['body', accessor([{ blockType: 'image', media: 8 }], '0', { blockType: 'image', media: 8 })],
    ...['id', 'blockType', 'blockName', 'media'].map((key) => [
      'body', [accessor({ blockType: 'image', media: 8 }, key, { id: 'row-1', blockType: 'image', blockName: 'Image', media: 8 }[key])],
    ]),
  ]) {
    assert.throws(() => project({ ...base, [field]: value }), denied);
    assert.equal(reads, 0);
  }
});

test('rejects non-index array properties and custom array prototypes', () => {
  const hidden = Object.defineProperty([2], 'extra', { value: true });
  const symbol = Object.assign([2], { [Symbol('extra')]: true });
  const custom = Object.setPrototypeOf([2], Object.create(Array.prototype));
  const nonEnumerable = Object.defineProperty([2], '0', { enumerable: false });
  for (const related of [hidden, symbol, custom, nonEnumerable]) {
    assert.throws(() => project({ ...base, related }), denied);
  }
  assert.deepEqual(project({ ...base, related: Object.freeze([2]) }).projectedData.related, [2]);
});
