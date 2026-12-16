import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeUploadAuthority } from './native-media-upload-authority.mts';

const input = { title: 'Imagem', alt: 'Descrição', bytes: Buffer.from('abc') };
const token = 'fixture-token';
function fixture(checkResult, storeResult) {
  const calls = [];
  const authority = createNativeUploadAuthority({
    async check(value) { assert.equal(value, token); calls.push('check'); return checkResult; },
    async store(value, command) { assert.equal(value, token); assert.equal(command, input); calls.push('store'); return storeResult; },
  });
  return { calls, authority };
}

test('pré-verificação exige autorização booleana explícita', async () => {
  for (const value of [true, false, null, undefined, 1, 'true', {}, { status: 200 }]) {
    const { calls, authority } = fixture(value, false);
    assert.equal(await authority.check(token), value === true);
    assert.deepEqual(calls, ['check']);
  }
});
test('escrita preserva recibos e erros previstos pela ingestão', async () => {
  for (const result of [{ status: 200, body: { id: 7 } }, { status: 201, body: { id: 7 } },
    { status: 400, body: { error: 'invalid_media' } }, { status: 409, body: { error: 'conflict' } }]) {
    const { calls, authority } = fixture(true, result);
    assert.equal(await authority.check(token), true);
    assert.deepEqual(await authority.store(token, input), result);
    assert.deepEqual(calls, ['check', 'store']);
  }
});
test('negação de escrita não produz recibo', async () => {
  for (const value of [false, null, undefined]) {
    assert.equal(await fixture(true, value).authority.store(token, input), false);
  }
});
test('retornos incompatíveis falham sem produzir resposta de sucesso', async () => {
  for (const value of [true, 0, '201', [], {}, { status: 201 }, { status: '201', body: {} },
    { status: 204, body: {} }, { status: 201, body: null }, { status: 201, body: [] }]) {
    await assert.rejects(fixture(true, value).authority.store(token, input), /Resultado de mídia incompatível/);
  }
});
test('erros da autoridade não são convertidos em permissão ou recibo', async () => {
  const authority = createNativeUploadAuthority({
    async check() { throw new Error('fixture denied'); },
    async store() { throw new Error('fixture failed'); },
  });
  await assert.rejects(authority.check(token), /fixture denied/);
  await assert.rejects(authority.store(token, input), /fixture failed/);
});
