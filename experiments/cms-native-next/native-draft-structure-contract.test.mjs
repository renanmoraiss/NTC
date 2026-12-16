import assert from 'node:assert/strict';
import test from 'node:test';
import { validContentLink } from '../cms-content/editorial-routes.mts';
import {
  DRAFT_STRUCTURE_MAX_BYTES, DRAFT_REQUEST_MAX_BYTES, DRAFT_MAX_BLOCKS, DRAFT_MAX_CATEGORIES,
  draftJsonBytes, validReferenceId, validDraftStructure,
} from './native-draft-structure-contract.mts';

const fixture = () => ({
  body: [
    { blockType: 'heading', text: 'Seção', level: 'h2' },
    { blockType: 'paragraph', runs: [{ text: 'Texto', format: 'strong', href: '/quem-somos/' }] },
    { blockType: 'list', style: 'ordered', items: [{ runs: [{ text: 'Item', format: 'plain', href: '' }] }] },
    { blockType: 'image', media: 9, alt: 'Imagem', caption: '' },
  ], categories: [2, 1],
});
test('contrato TypeScript mantém quatro blocos, ordem e limites UTF-8', () => {
  assert.deepEqual([DRAFT_STRUCTURE_MAX_BYTES, DRAFT_REQUEST_MAX_BYTES, DRAFT_MAX_BLOCKS, DRAFT_MAX_CATEGORIES], [8192, 16384, 48, 12]);
  const value = fixture();
  const before = JSON.stringify(value);
  assert.equal(validDraftStructure(value), true);
  assert.equal(JSON.stringify(value), before);
  assert.equal(draftJsonBytes(value), Buffer.byteLength(before, 'utf8'));
  const large = { body: Array.from({ length: 15 }, () => ({
    blockType: 'paragraph', runs: [{ text: 'é'.repeat(540), format: 'plain', href: '' }],
  })), categories: [] };
  assert.ok(draftJsonBytes(large) > DRAFT_STRUCTURE_MAX_BYTES);
  assert.equal(validDraftStructure(large), false);
});
test('contrato TypeScript recusa entradas inválidas sem coerção de referências', () => {
  for (const value of [null, undefined, '1', 0, -1, 1.5, 2147483648, Infinity, {}, [], true])
    assert.equal(validReferenceId(value), false);
  for (const value of [1, 2147483647]) assert.equal(validReferenceId(value), true);
  for (const value of [null, undefined, [], {}, 1, { body: [], categories: [], extra: true },
    { body: [], categories: [1, 1] }, { body: [], categories: ['1'] },
    { body: [{ blockType: 'paragraph', runs: [] }], categories: [] }])
    assert.equal(validDraftStructure(value), false);
  for (const change of [
    (doc) => { doc.body[0].level = 'h1'; },
    (doc) => { doc.body[1].runs[0].href = 'javascript:alert(1)'; },
    (doc) => { doc.body[2].items[0].runs[0].format = 'html'; },
    (doc) => { doc.body[3].media = '9'; },
    (doc) => { doc.body[3].caption = null; },
  ]) {
    const value = fixture();
    change(value);
    assert.equal(validDraftStructure(value), false);
  }
});
test('links compartilham validação sem coerção nem acesso à rede', () => {
  for (const value of ['/', '/quem-somos/', '/a/b/#section', 'https://example.invalid/a'])
    assert.equal(validContentLink(value), true);
  for (const value of [null, undefined, '', '//example.invalid', '/a/../b', '/a%2fb',
    'http://example.invalid', 'https://user:pass@example.invalid', 'https:///example.invalid',
    'javascript:alert(1)', 'https://example.invalid/a b'])
    assert.equal(validContentLink(value), false);
});
