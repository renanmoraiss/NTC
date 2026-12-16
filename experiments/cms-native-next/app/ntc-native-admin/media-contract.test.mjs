import assert from 'node:assert/strict';
import test from 'node:test';
import { maxBytes, validRecord, validReceipt, matchesDecision } from './media-contract.mts';
const sha256 = 'a'.repeat(64);
const row = { id: 7, title: 'Imagem', alt: 'Descrição', sha256, rights: 'authorized', round: 0, decisionAllowed: true };
const receipt = { id: 7, status: 'published', rights: 'authorized', mimeType: 'image/png', size: maxBytes, sha256 };
test('direitos aceitam projeções válidas e rejeitam ID divergente', () => {
  assert.equal(validRecord(row, 7), true);
  assert.equal(validRecord({ ...row, rights: 'restricted', round: 2147483647, decisionAllowed: false }, 7), true);
  assert.equal(validRecord(row, 8), false);
});
test('direitos rejeitam linhas malformadas e valores não tipados', () => {
  for (const item of [null, [], { ...row, id: '7' }, { ...row, title: null }, { ...row, alt: 3 }, { ...row, sha256: [sha256] }, { ...row, rights: 'other' }, { ...row, round: -1 }, { ...row, round: 2147483648 }, { ...row, decisionAllowed: 1 }]) assert.equal(validRecord(item, 7), false);
});
test('recibo exige PNG publicado, autorizado e tamanho dentro do limite', () => {
  assert.equal(validReceipt(receipt), true);
  assert.equal(validReceipt({ ...receipt, size: 1 }), true);
  for (const item of [null, { ...receipt, status: 'draft' }, { ...receipt, rights: 'restricted' }, { ...receipt, mimeType: 'image/jpeg' }, { ...receipt, size: 0 }, { ...receipt, size: maxBytes + 1 }, { ...receipt, size: '1' }, { ...receipt, id: 0 }, { ...receipt, sha256: [sha256] }, { ...receipt, sha256: sha256.toUpperCase() }]) assert.equal(validReceipt(item), false);
});
test('decisão exige mesmo ID, digest, próxima rodada e resultado correspondente', () => {
  const command = { command: 'decide', id: 7, sha256, round: 0, decision: 'revoke', confirmed: true };
  const decided = { ...row, round: 1, rights: 'restricted' };
  assert.equal(matchesDecision(decided, command), true);
  assert.equal(matchesDecision({ ...row, round: 2 }, { ...command, round: 1, decision: 'authorize' }), true);
  for (const change of [{ id: 8 }, { round: 0 }, { round: 2 }, { sha256: 'b'.repeat(64) }, { rights: 'authorized' }]) assert.equal(matchesDecision({ ...decided, ...change }, command), false);
  assert.equal(matchesDecision(row, { command: 'get', id: 7 }), true);
  assert.equal(matchesDecision(row, { command: 'get', id: 8 }), false);
});
