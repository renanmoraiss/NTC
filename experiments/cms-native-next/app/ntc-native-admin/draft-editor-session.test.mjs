import assert from 'node:assert/strict';
import test from 'node:test';
import { responseRecord, validBinding, validWithdrawPlan, validPublishedReceipt } from './draft-editor-session.mts';

const plan = { id: 7, revision: 10, round: 1, slug: 'pagina', publishedRevision: 11 };
test('vínculo exige string hexadecimal de 64 caracteres sem coerção', () => {
  const binding = 'a'.repeat(64);
  assert.equal(validBinding(binding), true);
  for (const value of [null, undefined, [binding], binding.toUpperCase(), 'a'.repeat(63), 'g'.repeat(64)]) assert.equal(validBinding(value), false);
});
test('resposta deve ser objeto não nulo e não array', () => {
  assert.equal(responseRecord({ binding: 'x' }), true);
  for (const value of [null, [], 'x', 1, undefined]) assert.equal(responseRecord(value), false);
});
test('plano de retirada exige identidade e revisão publicada posterior', () => {
  assert.equal(validWithdrawPlan(plan, 'pagina'), true);
  assert.equal(validWithdrawPlan(plan, 'outra'), false);
  for (const value of [null, { ...plan, publishedRevision: 10 }, { ...plan, publishedRevision: '11' }, { ...plan, publishedRevision: 2147483648 }, { ...plan, round: 0 }]) assert.equal(validWithdrawPlan(value, 'pagina'), false);
});
test('recibo publicado exige situação e plano válidos', () => {
  assert.equal(validPublishedReceipt({ ...plan, status: 'published' }, 'pagina'), true);
  for (const value of [plan, { ...plan, status: 'draft' }, { ...plan, status: 'published', publishedRevision: 9 }]) assert.equal(validPublishedReceipt(value, 'pagina'), false);
});
