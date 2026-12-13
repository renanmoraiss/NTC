import assert from 'node:assert/strict';
import test from 'node:test';
import { buildImportReview, reviewDependencies, classifySnapshot } from './import-review.mjs';

function fixture() {
  return {
    catalog: {
      pages: [
        {
          slug: 'analise-termica',
          title: 'Thermal',
          kind: 'page',
          localPath: '/analise-termica/',
          date: '2026-01-01',
          modified: '2026-01-01',
          categorySlugs: ['events'],
          forms: [],
        },
      ],
    },
    infrastructure: {
      labs: [
        {
          slug: 'lab',
          name: 'Laboratory',
          code: 'LAB',
          area: '20 m2',
          description: 'Description',
          installations: 'Installations',
          photos: [{ id: 1 }],
          techniques: ['analise-termica'],
          equipment: [{ item: 1, name: 'Tool', notes: 'Original', photo: 2 }],
        },
      ],
      common: [{ item: 1, name: 'Resource', photo: 3 }],
      software: [{ name: 'Software' }],
    },
    categoryTitles: { events: 'Events', empty: 'Empty' },
  };
}

const simple = (key, title = 'Title') => ({
  collection: 'categories',
  key,
  source: 'archiveCategories/' + key,
  data: { title },
  relations: [],
  blockers: [],
});

test('preserva metadados e relações sem inventar IDs', () => {
  const input = fixture();
  const report = buildImportReview(input.catalog, input.infrastructure, input.categoryTitles);
  const item = report.records.find((r) => r.key === 'lab-lab-1');
  assert.equal(item.data.description, 'Original');
  assert.equal(item.relations[0].key, 'lab');
  assert.equal(item.data.owner, undefined);
  assert.equal(item.data._status, undefined);
  assert.equal(report.readyForImport, false);
});

test('categoria sem registros e software permanecem explícitos', () => {
  const input = fixture();
  const report = buildImportReview(input.catalog, input.infrastructure, input.categoryTitles);
  assert.ok(report.deferred.some((r) => r.reason === 'archive-without-catalog-members'));
  assert.ok(report.deferred.some((r) => r.reason === 'software-stable-identity-review'));
});

test('ordena dependências antes do registro que as usa', () => {
  const records = [
    simple('cat'),
    {
      collection: 'entries',
      key: 'news',
      source: 'page',
      data: { title: 'News' },
      relations: [{ field: 'categories', collection: 'categories', key: 'cat' }],
      blockers: [],
    },
  ];
  const result = reviewDependencies(records.reverse());
  assert.equal(JSON.stringify(result.order), JSON.stringify(['categories:cat', 'entries:news']));
  assert.equal(result.issues.length, 0);
});

test('detecta duplicação e relações ausentes ou inválidas', () => {
  const r = {
    collection: 'equipment',
    key: 'tool',
    source: 'item',
    data: { title: 'Tool' },
    relations: [
      { field: 'laboratory', collection: 'laboratories', key: 'missing' },
      { field: 'owner', collection: 'users', key: 'owner' },
    ],
    blockers: [],
  };
  const result = reviewDependencies([simple('cat'), simple('cat'), r]);
  for (const code of [
    'duplicate-record-key',
    'missing-relation-target',
    'invalid-relation-field',
  ]) {
    assert.ok(result.issues.some((issue) => issue.code === code));
  }
  assert.ok(result.blocked.includes('equipment:tool'));
});

test('propaga bloqueio pela dependência', () => {
  const cat = { ...simple('cat'), blockers: ['review'] };
  const entry = {
    collection: 'entries',
    key: 'news',
    source: 'page',
    data: { title: 'News' },
    relations: [{ field: 'categories', collection: 'categories', key: 'cat' }],
    blockers: [],
  };
  assert.equal(reviewDependencies([entry, cat]).blocked.length, 2);
});

test('repetição hipotética não cria duplicata nem altera registros existentes', () => {
  const record = simple('cat');
  assert.equal(classifySnapshot([record]).operations[0].state, 'create-candidate');
  const previous = { ...record, managed: true };
  assert.equal(classifySnapshot([record], [previous]).operations[0].state, 'same-candidate');
  assert.equal(
    classifySnapshot([record], [{ ...previous, managed: false }]).operations[0].state,
    'conflict',
  );
  assert.equal(
    classifySnapshot([record], [{ ...previous, data: { title: 'Edited' } }]).operations[0].state,
    'conflict',
  );
  assert.equal(classifySnapshot([record], [previous, previous]).operations[0].state, 'conflict');
});

test('conflitos bloqueiam dependentes e não causam exclusões', () => {
  const cat = simple('cat');
  const entry = {
    collection: 'entries',
    key: 'news',
    source: 'page',
    data: { title: 'News' },
    relations: [{ field: 'categories', collection: 'categories', key: 'cat' }],
    blockers: [],
  };
  const result = classifySnapshot([cat, entry], [{ ...cat, managed: false }, simple('other')]);
  assert.equal(result.operations[0].state, 'conflict');
  assert.equal(result.operations[1].state, 'blocked');
  assert.equal(result.untouched[0], 'categories:other');
  assert.equal(result.readyForImport, false);
});

test('relatório determinístico e fontes intactas', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const run = () => buildImportReview(input.catalog, input.infrastructure, input.categoryTitles);
  assert.equal(JSON.stringify(run()), JSON.stringify(run()));
  assert.equal(JSON.stringify(input), before);
});
