import assert from 'node:assert/strict';
import test from 'node:test';
import { conflictFields, isFrozenDraft, resolveConflictFields } from './draft-conflict.mts';
import { fieldsFromDraft } from './draft-editor-contract.mts';

const current = { id: 7, revision: 10, status: 'draft', kind: 'page', slug: 'pagina', title: 'Remoto', summary: 'Resumo remoto', body: [{ blockType: 'heading', level: 'h2', text: 'Remoto' }], categories: [2], reviewState: 'editing', reviewRound: 1, reviewAllowed: false };
const local = { slug: 'outro', kind: 'post', title: 'Local', summary: 'Resumo local', body: [{ blockType: 'image', media: '', alt: '', caption: '' }], categoryText: '3, 4' };

test('conflito sem escolhas conserva a revisão remota', () => {
  assert.deepEqual(resolveConflictFields(current, local, []), fieldsFromDraft(current));
});

test('escolhas locais preservam identidade e campos não marcados', () => {
  const result = resolveConflictFields(current, local, ['title', 'categoryText']);
  assert.deepEqual(result, { ...fieldsFromDraft(current), title: local.title, categoryText: local.categoryText });
  assert.equal(result.slug, current.slug);
  assert.equal(result.kind, current.kind);
});

test('blocos são escolhidos integralmente e podem permanecer incompletos no formulário', () => {
  const before = JSON.stringify(current);
  const result = resolveConflictFields(current, local, ['body']);
  assert.deepEqual(result.body, local.body);
  assert.equal(result.body[0].media, '');
  assert.equal(JSON.stringify(current), before);
  assert.equal(result.categoryText, '2');
});

test('revisões congeladas ignoram escolhas locais; rejeição libera a edição', () => {
  const choices = conflictFields.map(([field]) => field);
  for (const reviewState of ['submitted', 'approved']) {
    const frozen = { ...current, reviewState };
    assert.equal(isFrozenDraft(frozen), true);
    assert.deepEqual(resolveConflictFields(frozen, local, choices), fieldsFromDraft(frozen));
  }
  const rejected = { ...current, reviewState: 'rejected' };
  assert.equal(isFrozenDraft(rejected), false);
  assert.deepEqual(resolveConflictFields(rejected, local, choices), { ...local, slug: current.slug, kind: current.kind });
});

test('campos desconhecidos não substituem slug, tipo ou revisão', () => {
  assert.deepEqual(resolveConflictFields(current, local, ['slug', 'kind', 'revision', '__proto__']), fieldsFromDraft(current));
});
