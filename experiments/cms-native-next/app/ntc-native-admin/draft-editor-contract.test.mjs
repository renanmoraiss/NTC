import assert from 'node:assert/strict';
import test from 'node:test';
import { empty, parseCategories, writeRequest, validDraft, validReview, validPublication, validRepairPlan, validPublicationHistory, validHistory, validComparison, validMediaPage, sameContent, fieldsFromDraft, sameRevision } from './draft-editor-contract.mts';
import { validDraftStructure } from '../../native-draft-structure-contract.mts';
const draft = { id: 7, revision: 10, status: 'draft', kind: 'page', slug: 'pagina', title: 'Título', summary: '', body: [], categories: [2], reviewState: 'editing', reviewRound: 0, reviewAllowed: false };
test('formulário mantém dados incompletos separados do contrato persistido', () => {
  assert.deepEqual(parseCategories(' 2, 3 '), [2, 3]);
  assert.deepEqual(parseCategories(' '), []);
  assert.equal(parseCategories('2,x'), null);
  assert.equal(writeRequest(empty, null).data.command, 'create');
  const fields = fieldsFromDraft(draft);
  const { data, structure } = writeRequest(fields, draft);
  assert.deepEqual(data, { command: 'update', id: 7, revision: 10, title: 'Título', summary: '', body: [], categories: [2] });
  assert.equal(validDraftStructure(structure), true);
  assert.equal(validDraftStructure(writeRequest({ ...fields, categoryText: '2,2' }, draft).structure), false);
});
test('revisão e rascunho exigem estados e estrutura válidos', () => {
  assert.equal(validDraft(draft), true);
  assert.equal(validDraft({ ...draft, reviewState: 'submitted', reviewRound: 1, reviewAllowed: true }), true);
  for (const item of [null, { ...draft, id: '7' }, { ...draft, reviewAllowed: true }, { ...draft, reviewState: 'approved' }, { ...draft, body: [{ blockType: 'image', media: '', alt: 'a', caption: '' }] }, { ...draft, categories: [2, 2] }]) assert.equal(validDraft(item), false);
  assert.equal(validReview({ reviewState: ['editing'], reviewRound: 0, reviewAllowed: false }), false);
});
test('planos de publicação e reparo exigem IDs, rodada e posições ordenadas', () => {
  const plan = { id: 7, revision: 10, round: 1, slug: 'pagina' };
  assert.equal(validPublication(plan, 'pagina'), true);
  assert.equal(validPublication(plan, 'outra'), false);
  assert.equal(validPublication({ ...plan, round: 0 }, 'pagina'), false);
  const repair = { ...plan, round: 0, positions: [1, 2], categoryPositions: [] };
  assert.equal(validRepairPlan(repair), true);
  for (const positions of [[2, 1], [1, 1], [49], [], ['1'], [null]]) assert.equal(validRepairPlan({ ...repair, positions }), false);
});
test('histórico de publicações restringe projeção, ordem, classificação e cursor', () => {
  const docs = Array.from({ length: 5 }, (_, i) => ({ publishedRevision: 9 - i, classification: 'verified', current: i === 0 }));
  const page = { id: 7, docs, next: 5 };
  assert.equal(validPublicationHistory(page, 7, 10), true);
  assert.equal(validPublicationHistory(page, 7, 9), false);
  assert.equal(validPublicationHistory({ ...page, next: 4 }, 7, 0), false);
  assert.equal(validPublicationHistory({ ...page, docs: [{ ...docs[0], secret: 'x' }] }, 7, 0), false);
  assert.equal(validPublicationHistory({ ...page, docs: [{ ...docs[0], classification: ['verified'] }] }, 7, 0), false);
  assert.equal(validPublicationHistory({ ...page, docs: [docs[0], { ...docs[1], current: true }], next: null }, 7, 0), false);
});
test('histórico e comparação vinculam as revisões ao rascunho carregado', () => {
  const history = { ...draft, versions: [{ revision: 10, title: 'Atual' }, { revision: 9, title: 'Anterior' }] };
  assert.equal(validHistory(history, draft), true);
  assert.equal(validHistory({ ...history, versions: history.versions.toReversed() }, draft), false);
  const previous = { ...draft, revision: 9 };
  assert.equal(validComparison({ current: draft, previous }, draft, 9), true);
  assert.equal(validComparison({ current: draft, previous: { ...previous, id: 8 } }, draft, 9), false);
  assert.equal(validComparison({ current: draft, previous }, draft, 8), false);
});
test('catálogo vincula revisão e rodada e valida paginação', () => {
  const docs = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, title: 'Imagem', alt: 'Descrição' }));
  const page = { id: 7, revision: 10, round: 0, docs, next: 20 };
  assert.equal(validMediaPage(page, draft, 0), true);
  assert.equal(validMediaPage(page, draft, 1), false);
  assert.equal(validMediaPage({ ...page, round: 1 }, draft, 0), false);
  assert.equal(validMediaPage({ ...page, docs: [{ ...docs[0], alt: ' ' }], next: null }, draft, 0), false);
  assert.equal(validMediaPage({ ...page, next: 19 }, draft, 0), false);
});
test('comparação local distingue conteúdo, revisão e estado de aprovação', () => {
  assert.equal(sameContent(draft, { ...draft, revision: 11 }), true);
  assert.equal(sameRevision(draft, { ...draft, revision: 11 }), false);
  assert.equal(sameRevision(draft, { ...draft, reviewRound: 1 }), false);
  assert.equal(sameContent(draft, { ...draft, categories: null }), false);
  assert.equal(sameContent(draft, { ...draft, title: 'Novo' }), false);
  assert.equal(sameRevision(draft, { ...draft }), true);
});
