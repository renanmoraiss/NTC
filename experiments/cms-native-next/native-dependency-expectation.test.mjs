import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareDependencyExpectation } from './native-dependency-expectation.mts';

const denied = (reason) => ({ classification: 'blocked', reason, authorized: false });
const invalid = denied('invalid-dependency-expectation');
const fingerprints = { sourceFingerprint: 'a'.repeat(64), candidateFingerprint: 'b'.repeat(64) };

function dependency(collection, key, id) {
  return {
    reviewedRecord: { collection, id: collection + ':' + key, ...fingerprints },
    expectedDocument: { id, owner: 5, _status: 'draft' },
  };
}

function fixture() {
  return {
    reviewedRecord: {
      id: 'entries:pagina',
      collection: 'entries',
      fields: { title: 'Página de revisão', sourceDate: null },
      bindings: [
        { field: 'categories', targets: ['categories:b', 'categories:a'], many: true },
        { field: 'cover', targets: ['media:capa'], many: false },
      ],
      body: [
        { fields: { blockType: 'heading', text: 'Título' }, mediaTarget: null },
        { fields: { blockType: 'image', caption: null }, mediaTarget: 'media:capa' },
      ],
    },
    expectedDocument: { id: 7, owner: 5 },
    dependencies: [
      dependency('categories', 'a', 10),
      dependency('categories', 'b', 15),
      dependency('media', 'capa', 10),
    ],
  };
}

test('prepara relações na ordem revisada, com controle de identidade por coleção', () => {
  const input = fixture();
  const before = structuredClone(input);
  const result = prepareDependencyExpectation(input);
  assert.equal(result.classification, 'expectation-prepared');
  assert.equal(result.authorized, false);
  assert.deepEqual(result.intended, {
    title: 'Página de revisão',
    sourceDate: null,
    id: 7,
    owner: 5,
    _status: 'draft',
    categories: [15, 10],
    cover: 10,
    body: [
      { blockType: 'heading', text: 'Título' },
      { blockType: 'image', caption: null, media: 10 },
    ],
  });
  assert.deepEqual(result.logicalKeys, ['categories:a', 'categories:b', 'media:capa']);
  assert.deepEqual(result.physicalKeys, ['categories:10', 'categories:15', 'media:10']);
  assert.equal(result.reviewedRecord, input.reviewedRecord);
  assert.equal(result.expectedDocument, input.expectedDocument);
  assert.equal(result.dependencies[2].reviewedRecord, input.dependencies[2].reviewedRecord);
  assert.equal(result.dependencies[2].expectedDocument, input.dependencies[2].expectedDocument);
  assert.deepEqual(input, before);
});

test('distingue referência ausente de dependência excedente na evidência de revisão', () => {
  const input = fixture();
  assert.deepEqual(
    prepareDependencyExpectation({ ...input, dependencies: input.dependencies.slice(0, 2) }),
    invalid,
  );
  assert.deepEqual(
    prepareDependencyExpectation({
      ...input,
      dependencies: [...input.dependencies, dependency('media', 'sobrando', 16)],
    }),
    denied('resolved-document-divergence'),
  );
  const categories = input.reviewedRecord.bindings[0];
  categories.targets.reverse();
  assert.deepEqual(prepareDependencyExpectation(input).intended.categories, [10, 15]);
});

test('recusa identidades duplicadas, proprietário divergente e alvos incompatíveis', () => {
  const mutations = [
    ({ dependencies }) => dependencies.push(dependency('categories', 'a', 99)),
    ({ dependencies }) => dependencies.push(dependency('categories', 'c', 10)),
    ({ dependencies }) => {
      dependencies[0].expectedDocument.owner = 6;
    },
    ({ dependencies }) => {
      dependencies[0].reviewedRecord.candidateFingerprint = 'inválido';
    },
    ({ dependencies }) => {
      dependencies[0].reviewedRecord.id = 'categories:\n';
    },
    ({ reviewedRecord }) => {
      reviewedRecord.fields.owner = 5;
    },
    ({ reviewedRecord }) => {
      reviewedRecord.bindings[0].targets = ['categories:a', 'categories:a'];
    },
    ({ reviewedRecord }) => {
      reviewedRecord.bindings[1].targets = ['categories:a'];
    },
    ({ reviewedRecord }) => {
      reviewedRecord.bindings[1].targets.push('media:capa');
    },
    ({ reviewedRecord }) => {
      reviewedRecord.body[1].fields.media = 10;
    },
  ];
  for (const mutate of mutations) {
    const input = fixture();
    mutate(input);
    assert.deepEqual(prepareDependencyExpectation(input), invalid, String(mutate));
  }
  assert.deepEqual(prepareDependencyExpectation(null), invalid);
  assert.deepEqual(
    prepareDependencyExpectation({
      ...fixture(),
      dependencies: Array(4097).fill(dependency('media', 'limite', 99)),
    }),
    invalid,
  );
});
