import assert from 'node:assert/strict';
import test from 'node:test';
import { blockTypes, emptyRun, newBlock, replaceAt, moveBlock, isChoice, runFormats, headingLevels, listStyles } from './draft-block-fields.mts';

test('cria blocos editáveis com os campos originais, inclusive imagem ainda vazia', () => {
  assert.deepEqual(blockTypes.map(newBlock), [
    { blockType: 'paragraph', runs: [{ text: '', format: 'plain', href: '' }] },
    { blockType: 'heading', text: '', level: 'h2' },
    { blockType: 'list', style: 'unordered', items: [{ runs: [emptyRun()] }] },
    { blockType: 'image', media: '', alt: '', caption: '' },
  ]);
  const first = newBlock('paragraph');
  first.runs[0].text = 'changed';
  assert.equal(newBlock('paragraph').runs[0].text, '');
});

test('opções de formulário recusam valores desconhecidos', () => {
  for (const choices of [runFormats, headingLevels, listStyles, blockTypes]) {
    for (const choice of choices) assert.equal(isChoice(choice, choices), true);
    for (const invalid of ['', 'unknown', 'constructor']) assert.equal(isChoice(invalid, choices), false);
  }
});

test('substituição mantém a coleção original intacta', () => {
  const original = [emptyRun(), emptyRun()];
  const edited = { ...original[1], text: 'novo' };
  assert.deepEqual(replaceAt(original, 1, edited), [original[0], edited]);
  assert.equal(original[1].text, '');
  assert.deepEqual(replaceAt(original, 3, edited), original);
});

test('movimentação conserva blocos e não modifica o array original', () => {
  const original = blockTypes.map(newBlock);
  const moved = moveBlock(original, 1, -1);
  assert.deepEqual(moved, [original[1], original[0], original[2], original[3]]);
  assert.deepEqual(moveBlock(moved, 0, 1), original);
  assert.deepEqual(original.map(block => block.blockType), blockTypes);
});

test('movimentação inválida não cria posições vazias nem perde conteúdo', () => {
  const body = blockTypes.map(newBlock);
  for (const [index, offset] of [[0, -1], [3, 1], [-1, 1], [4, -1], [1.5, 1], [0, 2]]) assert.equal(moveBlock(body, index, offset), null);
  assert.equal(moveBlock([], 0, 1), null);
});
