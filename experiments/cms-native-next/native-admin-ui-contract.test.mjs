import assert from 'node:assert/strict';
import test from 'node:test';
import { contentLabels, navigationLabels, isContentCollection, validNavigation, validResult } from './app/admin-read-contract.mts';

const entry = { slug: 'entries', group: 'Editorial', columns: ['title'] };
const navigation = { operationsEnabled: false, collections: [entry] };
const doc = { id: 1, title: 'Título', status: 'draft' };
const page = { collection: 'entries', docs: [doc], next: null };

test('navegação mantém as onze coleções e somente dez são consultáveis', () => {
  assert.equal(Object.keys(contentLabels).length, 10);
  assert.equal(Object.keys(navigationLabels).length, 11);
  assert.equal(validNavigation({ operationsEnabled: false, collections: Object.keys(navigationLabels).map(slug => ({ ...entry, slug })) }), true);
  for (const slug of Object.keys(contentLabels)) assert.equal(isContentCollection(slug), true);
  for (const slug of ['users', 'constructor', '__proto__', null, ['entries']]) assert.equal(isContentCollection(slug), false);
});

test('navegação recusa operações habilitadas, coleção repetida e metadados inválidos', () => {
  assert.equal(validNavigation(navigation), true);
  for (const data of [null, [], {}, { ...navigation, operationsEnabled: true }, { ...navigation, collections: [] }, { ...navigation, collections: [entry, entry] }, ...[null, { ...entry, slug: 'constructor' }, { ...entry, slug: ['entries'] }, { ...entry, group: '' }, { ...entry, group: 'x'.repeat(81) }, { ...entry, columns: [] }, { ...entry, columns: [1] }, { ...entry, columns: Array(17).fill('title') }].map(item => ({ ...navigation, collections: [item] }))]) assert.equal(validNavigation(data), false);
});

test('registros aceitam projeções válidas, inclusive título e estado nulos', () => {
  assert.equal(validResult(page, 'entries', 0), true);
  assert.equal(validResult({ ...page, docs: [{ id: 3, title: null, status: null }] }, 'entries', 2), true);
  assert.equal(validResult({ ...page, docs: [] }, 'entries', 2), true);
  assert.equal(validResult(page, 'media', 0), false);
  assert.equal(validResult({ ...page, collection: 'users' }, 'users', 0), false);
});

test('registros recusam linhas inválidas e IDs fora da ordem, sem lançar exceção', () => {
  for (const docs of [[null], [doc, doc], [{ ...doc, id: '1' }], [{ ...doc, id: 0 }], [{ ...doc, status: 'deleted' }], [{ ...doc, title: 'a'.repeat(301) }], [doc, null], Array.from({ length: 21 }, (_, i) => ({ ...doc, id: i + 1 }))]) assert.equal(validResult({ ...page, docs }, 'entries', 0), false);
  assert.equal(validResult(page, 'entries', 1), false);
  assert.equal(validResult(page, 'entries', NaN), false);
});

test('paginação exige vinte registros e cursor igual ao último ID', () => {
  const docs = Array.from({ length: 20 }, (_, i) => ({ ...doc, id: i + 1 }));
  assert.equal(validResult({ ...page, docs, next: 20 }, 'entries', 0), true);
  assert.equal(validResult({ ...page, docs, next: null }, 'entries', 0), true);
  assert.equal(validResult({ ...page, docs, next: 21 }, 'entries', 0), false);
  assert.equal(validResult({ ...page, next: 1 }, 'entries', 0), false);
});
