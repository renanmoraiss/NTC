import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyEditorialRevisions } from './cms-native-navigation-revisions.mts';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

const literal = '<img src=x onerror=alert(1)>';
const previous = { id: 42, revision: 1, title: 'Rascunho no navegador', body: [] };
const current = { ...previous, revision: 2, title: 'Revisão no navegador' };
const restored = { ...previous, revision: 3 };

function fixture({ cache = 'private, no-store', unsafe = false, versions = { current, previous }, receipt = restored, enabled = false, leak = false } = {}) {
  const calls = [];
  let title = '';
  let stage = '';
  let historyCount = 2;
  let cleared = false;
  let index = 0;
  const responses = [{}, {}, versions, receipt];
  function locator(name) {
    return {
      async fill(value) { title = value; calls.push(['fill', value]); },
      async click() {
        calls.push(['click', name]);
        if (name === 'Restaurar como nova revisão') { title = previous.title; historyCount = 3; }
      },
      async check() { calls.push(['check', name]); },
      async count() {
        if (name.endsWith('img, script, iframe, a')) return unsafe ? 1 : 0;
        if (name.endsWith('tbody tr')) return historyCount;
        return cleared && leak ? 1 : 0;
      },
      async isDisabled() { return !enabled; },
      async inputValue() { return title; },
      async innerText() {
        if (name.endsWith('/h3')) return current.title;
        if (name.endsWith('/h4')) return 'Seção visual';
        if (name.endsWith('/figure')) return 'Alternativa visual';
        return [current.title, previous.title, 'Parágrafo visual', literal, 'Alterado'].join(' ');
      },
      async waitFor() { calls.push(['visible', name]); },
      locator(selector) { return locator(name + '/' + selector); },
      getByRole(role, options) { return locator(String(options.name)); },
      async evaluate(predicate) { return predicate({ scrollWidth: 100, clientWidth: 100 }); },
    };
  }
  const page = {
    locator,
    getByLabel: locator,
    getByText: locator,
    getByRole: (role, options) => locator(String(options.name)),
    async waitForResponse(predicate) {
      calls.push(['response', stage]);
      const response = { url: () => origin + '/api/ntc/admin/drafts', status: () => 200, headers: () => ({ 'cache-control': cache }), json: async () => responses[index] };
      const body = responses[index++];
      response.json = async () => body;
      assert.ok(predicate(response));
      assert.ok(!predicate({ ...response, url: () => 'https://outside.invalid/api/ntc/admin/drafts' }));
      return response;
    },
  };
  const ports = {
    async useCookie(cookie) { assert.equal(cookie, null); calls.push(['cookie', cookie]); },
    async draftAction(...args) { calls.push(['draft', ...args]); title = ''; cleared = true; },
    setStage(value) { stage = value; calls.push(['stage', value]); },
  };
  return { calls, run: () => verifyEditorialRevisions(page, literal, ports) };
}

test('private preview through restoration preserves the full sequence and clears on refusal', async () => {
  const f = fixture();
  const result = await f.run();
  assert.deepEqual(result.restored, restored);
  assert.equal(result.previousButton, 'Comparar revisão 2');
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'stage').map(([, value]) => value), [
    'prévia privada da revisão salva no navegador', 'histórico editorial no navegador',
    'comparação de revisões no navegador', 'restauração confirmada no navegador', 'recusa de escrita sem sessão',
  ]);
  const confirmation = f.calls.findIndex(([kind]) => kind === 'check');
  const write = f.calls.findIndex(([kind, name]) => kind === 'click' && name === 'Restaurar como nova revisão');
  assert.ok(confirmation >= 0 && confirmation < write);
  assert.deepEqual(f.calls.slice(-2), [['cookie', null], ['draft', 'Salvar revisão', 401, 'Operação não confirmada.']]);
});

test('public cache or active markup fails before history and restoration', async () => {
  for (const options of [{ cache: 'public' }, { unsafe: true }]) {
    const f = fixture(options);
    await assert.rejects(f.run());
    assert.equal(f.calls.filter(([kind]) => kind === 'stage').length, 1);
  }
});

test('malformed comparison revisions or enabled confirmation controls prevent restoration', async () => {
  for (const options of [{ versions: null }, { versions: { current: { revision: '2' }, previous } }, { enabled: true }]) {
    const f = fixture(options);
    await assert.rejects(f.run());
    assert.ok(!f.calls.some(([kind]) => kind === 'check'));
    assert.ok(!f.calls.some(([kind, name]) => kind === 'click' && name === 'Restaurar como nova revisão'));
  }
});

test('non-incremented or changed restored snapshot and retained private data fail the proof', async () => {
  for (const options of [{ receipt: { ...restored, revision: 2 } }, { receipt: { ...restored, title: 'unexpected' } }, { leak: true }]) {
    await assert.rejects(fixture(options).run());
  }
});
