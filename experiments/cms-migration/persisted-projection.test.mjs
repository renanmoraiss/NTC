import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContentCollections } from './payload-contract-schema.mjs';
import { projectPersistedDocument } from './persisted-projection.mts';
import { fingerprint } from './payload-contract.mjs';
import { classifyManagedDraft } from './institutional-import.mjs';

const definitions = await loadContentCollections();
const project = (collection, doc) => projectPersistedDocument(collection, doc, definitions);
const base = {
  id: 10,
  owner: 7,
  slug: 'synthetic-review',
  title: 'Synthetic title',
  _status: 'draft',
};
function fixture(collection) {
  const doc = { ...base };
  if (collection === 'entries') doc.kind = 'post';
  if (collection === 'laboratories') doc.code = 'TEST';
  if (collection === 'equipment') doc.kind = 'equipment';
  if (collection === 'people') doc.membership = 'unverified';
  if (collection === 'media') {
    delete doc.slug;
    Object.assign(doc, {
      alt: 'Synthetic image',
      rights: 'unverified',
      filename: 'synthetic.png',
      mimeType: 'image/png',
      filesize: 128,
      width: 8,
      height: 8,
    });
  }
  return doc;
}
const invalid = (collection, doc) =>
  assert.throws(() => project(collection, doc), /Invalid persisted content projection/);

test('all ten real collections project every declared field without changing the snapshot', () => {
  assert.equal(definitions.length, 10);
  for (const definition of definitions) {
    const doc = fixture(definition.slug);
    const original = structuredClone(doc);
    const result = project(definition.slug, doc);
    assert.equal(result.id, 10);
    assert.equal(result.status, 'draft');
    assert.equal(result.lookupValue, definition.slug === 'media' ? 'synthetic.png' : base.slug);
    assert.equal(result.projectedData.owner, 7);
    for (const field of definition.fields)
      assert.ok(Object.hasOwn(result.projectedData, field.name), field.name);
    assert.deepEqual(doc, original);
  }
});

test('unknown collections, incomplete schemas and unknown fields fail closed', () => {
  invalid('users', base);
  invalid('categories', { ...base, unexpected: 'value' });
  assert.throws(() => projectPersistedDocument('categories', base, definitions.slice(1)));
  assert.throws(() =>
    projectPersistedDocument('categories', base, [...definitions.slice(1), definitions[1]]),
  );
});

test('identity, owner and status require actual PostgreSQL numeric identifiers', () => {
  for (const bad of [0, -1, '10', 1.5, Number.MAX_SAFE_INTEGER + 1, null]) {
    invalid('categories', { ...base, id: bad });
    invalid('categories', { ...base, owner: bad });
  }
  invalid('categories', { ...base, owner: { id: 7 } });
  invalid('categories', { ...base, _status: 'unknown' });
  assert.equal(project('categories', { ...base, _status: 'published' }).status, 'published');
});

test('optional absence is normalized but empty text and whitespace are not erased', () => {
  const doc = fixture('partners');
  const absent = project('partners', doc);
  assert.deepEqual(absent, project('partners', { ...doc, description: null }));
  assert.notDeepEqual(absent, project('partners', { ...doc, description: '' }));
  assert.notDeepEqual(absent, project('partners', { ...doc, description: ' ' }));
  invalid('partners', { ...doc, title: '' });
  invalid('partners', { ...doc, website: 'javascript:alert(1)' });
});

test('ordered relationships retain identity and reject populated, duplicate or malformed values', () => {
  const doc = { ...fixture('projects'), people: [3, 2], partners: [4], laboratories: [5] };
  const result = project('projects', doc);
  assert.deepEqual(result.projectedData.people, [3, 2]);
  assert.notDeepEqual(result, project('projects', { ...doc, people: [2, 3] }));
  for (const people of [[3, 3], [0], ['3'], [{ id: 3 }], [null], 3, new Array(1)])
    invalid('projects', { ...doc, people });
  assert.deepEqual(project('projects', { ...doc, people: null }).projectedData.people, []);
  invalid('equipment', { ...fixture('equipment'), laboratory: { id: 3 } });
});

function bodyFixture() {
  return [
    {
      id: 'row-1',
      blockType: 'paragraph',
      runs: [{ id: 'run-1', text: 'Exact text ', format: 'strong', href: '/quem-somos/' }],
    },
    { id: 'row-2', blockType: 'heading', text: 'Heading', level: 'h2' },
    {
      id: 'row-3',
      blockType: 'list',
      style: 'ordered',
      items: [{ id: 'item-1', runs: [{ id: 'run-2', text: 'Item', format: 'plain' }] }],
    },
    {
      id: 'row-4',
      blockType: 'image',
      media: 12,
      alt: 'Synthetic alt',
      caption: 'Caption',
      blockName: 'Label',
    },
  ];
}

test('entries and services preserve all four block types, text, order, labels and nested relations', () => {
  for (const collection of ['entries', 'services']) {
    const doc = { ...fixture(collection), body: bodyFixture() };
    const result = project(collection, doc);
    const blocks = result.projectedData.body;
    assert.equal(blocks[0].runs[0].text, 'Exact text ');
    assert.equal(blocks[2].items[0].runs[0].text, 'Item');
    assert.equal(blocks[3].media, 12);
    assert.equal(blocks[3].blockName, 'Label');
    assert.notDeepEqual(result, project(collection, { ...doc, body: [...doc.body].reverse() }));
    const changed = structuredClone(doc);
    changed.body[3].media = 13;
    assert.notDeepEqual(result, project(collection, changed));
  }
});

test('generated nested IDs and system timestamps do not alter semantic projection', () => {
  const doc = { ...fixture('entries'), body: bodyFixture(), updatedAt: '2026-12-13T00:00:00.000Z' };
  const changed = structuredClone(doc);
  changed.body[0].id = 'other-row';
  changed.body[0].runs[0].id = 'other-run';
  changed.updatedAt = '2026-12-14T00:00:00.000Z';
  assert.deepEqual(project('entries', doc), project('entries', changed));
});

test('unknown blocks, row fields, duplicate IDs, invalid links and missing required values are refused', () => {
  const doc = fixture('entries');
  for (const edit of [
    (body) => {
      body[0].blockType = 'html';
    },
    (body) => {
      body[0].runs[0].html = '<script>';
    },
    (body) => {
      body[1].id = body[0].id;
    },
    (body) => {
      body[0].runs[0].href = '//example.invalid';
    },
    (body) => {
      delete body[3].media;
    },
    (body) => {
      body[0].runs = [];
    },
    (body) => {
      body[3].media = { id: 12 };
    },
    (body) => {
      body[0].runs[0].format = 'unknown';
    },
  ]) {
    const body = bodyFixture();
    edit(body);
    invalid('entries', { ...doc, body });
  }
});

test('dates are canonical UTC instants; historical date strings remain exact', () => {
  const doc = {
    ...fixture('entries'),
    publicationDate: '2026-12-13T00:00:00.000Z',
    sourceDate: '2026-12-13',
  };
  const result = project('entries', doc).projectedData;
  assert.equal(result.publicationDate, doc.publicationDate);
  assert.equal(result.sourceDate, doc.sourceDate);
  for (const date of ['2026-12-13', '2026-12-13T00:00:00', '2026-02-30T00:00:00.000Z'])
    invalid('entries', { ...doc, publicationDate: date });
});

test('media native metadata is included without interpreting it as proof of file bytes or rights', () => {
  const doc = {
    ...fixture('media'),
    focalX: 0,
    focalY: 50.5,
    sourceDigest: 'synthetic-digest',
    url: '/private/synthetic.png',
  };
  const result = project('media', doc);
  assert.equal(result.projectedData.focalX, 0);
  assert.equal(result.projectedData.rights, 'unverified');
  assert.equal(result.projectedData.filename, doc.filename);
  assert.notDeepEqual(result, project('media', { ...doc, width: 9 }));
  assert.notDeepEqual(result, project('media', { ...doc, url: '/other/synthetic.png' }));
  for (const change of [
    { filename: '../a.png' },
    { mimeType: 'image/gif' },
    { filesize: 0 },
    { width: -1 },
    { focalX: 101 },
  ])
    invalid('media', { ...doc, ...change });
});

test('optional public email and other editorial fields are compared, never silently omitted', () => {
  const doc = fixture('people');
  assert.notDeepEqual(
    project('people', doc),
    project('people', { ...doc, publicEmail: 'synthetic@example.invalid' }),
  );
  invalid('equipment', { ...fixture('equipment'), year: 1799 });
  invalid('entries', { ...fixture('entries'), slug: 'admin' });
});

test('provenance classifier detects edits, missing provenance, publication and identity substitution', () => {
  const doc = fixture('projects');
  const normalized = project('projects', doc);
  const expected = {
    id: 'projects:synthetic',
    collection: 'projects',
    lookup: { field: 'slug', value: doc.slug },
    operationFingerprint: fingerprint('synthetic-operation'),
    dataFingerprint: fingerprint(normalized.projectedData),
  };
  const row = {
    id: expected.id,
    collection: expected.collection,
    documentId: doc.id,
    operationFingerprint: expected.operationFingerprint,
    dataFingerprint: expected.dataFingerprint,
  };
  assert.equal(classifyManagedDraft(expected, [normalized], [row]), 'same-candidate');
  assert.equal(classifyManagedDraft(expected, [normalized], []), 'conflict-unmanaged');
  for (const change of [
    { description: 'edited' },
    { owner: 8 },
    { _status: 'published' },
    { id: 11 },
  ]) {
    assert.equal(
      classifyManagedDraft(expected, [project('projects', { ...doc, ...change })], [row]),
      'conflict-divergent',
    );
  }
});
