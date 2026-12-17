import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeNavigationActions } from './cms-native-navigation-actions.mts';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

function fixture({ endpoint, status = 200, body = 'ação', budget = String(Buffer.byteLength(body ?? '')) }) {
  const calls = [];
  const response = {
    url: () => origin + '/api/ntc/admin/' + endpoint,
    status: () => status,
    request: () => ({ postData: () => body }),
    json: async () => ({ fixture: true }),
  };
  function locator(selector) {
    return {
      async click() { calls.push(['click', selector]); },
      async getAttribute(name) { calls.push(['attribute', selector, name]); return budget; },
      filter(options) { calls.push(['filter', selector, options]); return this; },
      async waitFor(options) { calls.push(['visible', selector, options]); },
    };
  }
  const page = {
    async waitForResponse(predicate) {
      calls.push(['response', endpoint]);
      assert.ok(predicate(response));
      assert.ok(!predicate({ ...response, url: () => 'https://outside.invalid/api/ntc/admin/' + endpoint }));
      assert.ok(!predicate({ ...response, url: () => response.url() + '-other' }));
      return response;
    },
    getByRole(role, options) { return locator([role, options]); },
    locator,
  };
  return { calls, response, ...createNativeNavigationActions(page) };
}

test('navigation and content subscribe before clicking and wait for the expected visible status', async () => {
  for (const [endpoint, action, status, button, selector, message] of [
    ['navigation', 'refresh', 200, { name: 'Atualizar coleções' }, ['status', undefined], 'Coleções disponíveis'],
    ['navigation', 'refresh', 403, { name: 'Atualizar coleções' }, ['status', undefined], 'Acesso indisponível'],
    ['content', 'readRecords', 200, { name: 'Consultar', exact: true }, '[data-ntc-content-status]', 'Registros disponíveis'],
    ['content', 'readRecords', 401, { name: 'Consultar', exact: true }, '[data-ntc-content-status]', 'Consulta indisponível'],
  ]) {
    const f = fixture({ endpoint, status });
    await f[action](status);
    assert.deepEqual(f.calls, [
      ['response', endpoint],
      ['click', ['button', button]],
      ['filter', selector, { hasText: message }],
      ['visible', selector, { state: 'visible' }],
    ]);
  }
});

test('draft writes compare UTF-8 byte count and preserve the original response', async () => {
  const f = fixture({ endpoint: 'drafts', status: 201 });
  const result = await f.draftAction('Criar rascunho', 201, 'Rascunho salvo.');
  assert.equal(result, f.response);
  assert.deepEqual(await result.json(), { fixture: true });
  assert.deepEqual(f.calls, [
    ['attribute', '[data-ntc-draft-budget]', 'data-ntc-draft-budget'],
    ['response', 'drafts'],
    ['click', ['button', { name: 'Criar rascunho', exact: true }]],
    ['filter', '[data-ntc-draft-status]', { hasText: 'Rascunho salvo.' }],
    ['visible', '[data-ntc-draft-status]', { state: 'visible' }],
  ]);
});

test('draft reads do not require a write body or budget', async () => {
  const f = fixture({ endpoint: 'drafts', body: null, budget: null });
  assert.equal(await f.draftAction('Abrir rascunho', 200, 'Rascunho aberto.'), f.response);
});

test('incorrect HTTP status or missing and inconsistent write budgets fail before UI confirmation', async () => {
  const read = fixture({ endpoint: 'navigation', status: 403 });
  await assert.rejects(read.refresh(200));
  assert.equal(read.calls.length, 2);
  for (const options of [
    { status: 403 }, { budget: '4' }, { budget: null }, { budget: '' }, { body: null },
  ]) {
    const f = fixture({ endpoint: 'drafts', ...options });
    await assert.rejects(f.draftAction('Salvar revisão', 200, 'Rascunho salvo.'));
    assert.equal(f.calls.length, 3);
  }
});
