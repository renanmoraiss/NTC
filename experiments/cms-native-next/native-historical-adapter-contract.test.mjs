import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeImportEvidence, readHistoricalProjectionLimits } from './native-historical-adapter-contract.mts';

const definitions = () => [{ slug: 'entries', fields: [{ name: 'body', type: 'blocks', maxRows: 200, blocks: [
  { slug: 'paragraph', fields: [{ name: 'runs', type: 'array', maxRows: 80 }] },
  { slug: 'list', fields: [{ name: 'items', type: 'array', maxRows: 100 }] },
] }] }];
const blocked = reason => ({ classification: 'blocked', reason, authorized: false });

test('limites históricos derivam do modelo e não do editor', () => {
  const model = definitions();
  assert.deepEqual(readHistoricalProjectionLimits(model), { blockLimit: 200, runLimit: 80, itemLimit: 100 });
  model[0].fields[0].maxRows = 240;
  assert.equal(readHistoricalProjectionLimits(model).blockLimit, 240);
});
test('modelo ausente, ambíguo ou de tipo incompatível falha fechado', () => {
  for (const value of [null, [], [...definitions(), ...definitions()]]) assert.throws(() => readHistoricalProjectionLimits(value), /Modelo histórico incompatível/);
  for (const change of [body => { body.blocks.pop(); }, body => { body.type = 'array'; }, body => { body.blocks[0].fields = []; }, body => { body.blocks[1].fields[0].type = 'text'; }]) {
    const model = definitions(); change(model[0].fields[0]);
    assert.throws(() => readHistoricalProjectionLimits(model), /Modelo histórico incompatível/);
  }
});
test('limites inválidos não são convertidos ou substituídos silenciosamente', () => {
  for (const value of [0, -1, 1.5, '200', Infinity, undefined]) {
    const model = definitions(); model[0].fields[0].maxRows = value;
    assert.throws(() => readHistoricalProjectionLimits(model), /Modelo histórico incompatível/);
  }
});
test('resultado diagnóstico válido conserva classificação e motivo', () => {
  const matched = { classification: 'import-evidence-matched', reason: null, authorized: false };
  assert.deepEqual(normalizeImportEvidence(matched), matched);
  assert.deepEqual(normalizeImportEvidence(blocked('conflict-divergent')), blocked('conflict-divergent'));
});
test('resultado legado inválido ou autorizado nunca produz match', () => {
  for (const value of [null, true, {}, { classification: 'import-evidence-matched', reason: null, authorized: true },
    { classification: 'import-evidence-matched', reason: 'unexpected', authorized: false },
    { classification: 'blocked', reason: null, authorized: false }]) {
    assert.deepEqual(normalizeImportEvidence(value), blocked('invalid-reviewed-evidence'));
  }
});
