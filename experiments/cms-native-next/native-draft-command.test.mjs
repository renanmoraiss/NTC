import assert from 'node:assert/strict';
import test from 'node:test';
import { validDraftCommand, commandStructure, emptyStructure } from './native-draft-command.mts';

const rev = { id: 1, revision: 3 };
const round = { ...rev, round: 1 };
const confirmed = { ...round, confirmed: true };
const create = { command: 'create', kind: 'page', slug: 'nova-pagina', title: 'Título', summary: '' };
const update = { command: 'update', ...rev, title: 'Título', summary: 'Resumo' };
const structure = { body: [{ blockType: 'heading', level: 'h2', text: 'Seção' }], categories: [2] };
const valid = [
  { command: 'session-check' },
  ...['get', 'repair-check', 'publish-check', 'publication', 'unpublish-check', 'return-check'].map(command => ({ command, slug: 'nova-pagina' })),
  { command: 'unpublish', ...confirmed, publishedRevision: 4 },
  ...['publish', 'return'].map(command => ({ command, ...confirmed })),
  { command: 'repair', ...confirmed, round: 0, positions: [1, 48], categoryPositions: [12] },
  { command: 'publication-history', id: 1, before: 0 },
  { command: 'publication-provenance', id: 1, target: 2 },
  { command: 'history', ...rev },
  { command: 'media', ...rev, round: 0, after: 0 },
  ...['preview', 'submit'].map(command => ({ command, ...rev, round: 0 })),
  ...['approve', 'reject'].map(decision => ({ command: 'decide', ...round, decision })),
  ...['compare', 'restore'].map(command => ({ command, ...rev, target: 2 })),
  create, update, { ...create, ...structure }, { ...update, ...structure },
];

test('aceita todos os comandos existentes e recusa campos extras de autoridade', () => {
  for (const data of valid) {
    assert.equal(validDraftCommand(data), true, data.command);
    assert.equal(validDraftCommand({ ...data, ownerId: 9 }), false, data.command);
    assert.equal(validDraftCommand({ ...data, assurance: 'mfa' }), false, data.command);
  }
  for (const data of [null, [], 0, {}, { command: 'delete' }]) assert.equal(validDraftCommand(data), false);
});

test('slug editorial, texto, tipo e limites preservam contrato fechado', () => {
  for (const slug of ['admin', 'api', '880-2', 'contato', 'A', 'a/b', ' a', 'a'.repeat(161)]) assert.equal(validDraftCommand({ ...create, slug }), false);
  for (const data of [{ ...create, title: '' }, { ...create, title: ' a' }, { ...create, title: 'a'.repeat(301) }, { ...create, summary: 'a'.repeat(601) }, { ...create, title: 'a\nb' }, { ...create, kind: 'other' }]) assert.equal(validDraftCommand(data), false);
  assert.equal(validDraftCommand({ ...create, title: 'a'.repeat(300), summary: 'b'.repeat(600), kind: 'post' }), true);
});

test('criação e atualização aceitam estrutura completa ou ausente, nunca parcial', () => {
  assert.equal(commandStructure(create), null);
  assert.deepEqual(commandStructure({ ...create, ...structure }), structure);
  assert.deepEqual(emptyStructure(), { body: [], categories: [] });
  assert.notEqual(emptyStructure().body, emptyStructure().body);
  for (const command of [create, update]) {
    assert.equal(validDraftCommand({ ...command, ...emptyStructure() }), true);
    for (const extra of [{ body: [] }, { categories: [] }, { ...structure, categories: [2, 2] }, { ...structure, body: [{ blockType: 'image', media: 0, alt: 'a', caption: '' }] }, { ...structure, body: Array.from({ length: 49 }, () => structure.body[0]) }]) assert.equal(validDraftCommand({ ...command, ...extra }), false);
  }
});

test('revisões, publicação, retirada e confirmação recusam valores obsoletos no formato', () => {
  for (const id of [0, -1, 1.2, '1', 2147483648]) assert.equal(validDraftCommand({ ...update, id }), false);
  for (const command of ['compare', 'restore']) for (const target of [0, 3, 4]) assert.equal(validDraftCommand({ command, ...rev, target }), false);
  for (const command of ['publish', 'return', 'unpublish']) for (const invalid of [{ confirmed: false }, { round: 0 }, { revision: '3' }]) {
    const data = { command, ...confirmed, ...(command === 'unpublish' ? { publishedRevision: 4 } : {}), ...invalid };
    assert.equal(validDraftCommand(data), false);
  }
  assert.equal(validDraftCommand({ command: 'unpublish', ...confirmed, publishedRevision: 3 }), false);
});

test('reparo exige posições crescentes, únicas, dentro dos limites e confirmação', () => {
  const repair = { command: 'repair', ...confirmed, positions: [1], categoryPositions: [] };
  for (const extra of [{ positions: [] }, { positions: [2, 1] }, { positions: [1, 1] }, { positions: [49] }, { positions: ['1'] }, { categoryPositions: [13] }, { confirmed: false }]) assert.equal(validDraftCommand({ ...repair, ...extra }), false);
  assert.equal(validDraftCommand({ ...repair, positions: [], categoryPositions: [1], round: 0 }), true);
});

test('revisão e cursores respeitam zero somente nas operações previstas', () => {
  for (const command of ['preview', 'submit', 'media']) assert.equal(validDraftCommand({ command, ...rev, round: 0, ...(command === 'media' ? { after: 0 } : {}) }), true);
  assert.equal(validDraftCommand({ command: 'decide', ...rev, round: 0, decision: 'approve' }), false);
  assert.equal(validDraftCommand({ command: 'decide', ...round, decision: 'return' }), false);
  assert.equal(validDraftCommand({ command: 'media', ...round, after: -1 }), false);
  assert.equal(validDraftCommand({ command: 'publication-history', id: 1, before: '0' }), false);
});
