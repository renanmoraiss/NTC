import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyEditorialReview } from './cms-native-navigation-review.mts';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

const restored = { id: 42, revision: 3, body: [{ blockType: 'heading' }] };
const inputs = { author: 'author', editor: 'editor', previousButton: 'Comparar revisão 2', restored };
function fixture({ record = restored, wrongDecision = false, enabled = false, leak = false } = {}) {
  const calls = [];
  const responses = [
    { ...record, reviewState: 'submitted', reviewRound: 1 },
    { id: 42, revision: 3, reviewState: wrongDecision ? 'rejected' : 'approved', reviewRound: 1 },
    {}, {},
  ];
  let index = 0;
  function locator(name) {
    return {
      async fill(value) { calls.push(['fill', name, value]); },
      async click() { calls.push(['click', name]); },
      async check() { calls.push(['check', name]); },
      async count() { return name.endsWith('tbody tr') ? 3 : leak && name === '[data-ntc-draft-preview]' ? 1 : 0; },
      async isDisabled() { return !enabled; },
      async inputValue() { return ''; },
      async waitFor() {},
      locator(selector) { return locator(name + '/' + selector); },
      getByRole(role, options) { return locator(options.name); },
    };
  }
  const page = {
    getByLabel: locator, getByText: locator, locator,
    getByRole: (role, options) => locator(options.name),
    async waitForResponse(predicate) {
      const i = index++;
      calls.push(['response', i]);
      const result = { url: () => origin + '/api/ntc/admin/drafts', status: () => i === 3 ? 401 : 200, json: async () => responses[i] };
      assert.ok(predicate(result));
      assert.ok(!predicate({ ...result, url: () => 'https://outside.invalid/api/ntc/admin/drafts' }));
      return result;
    },
  };
  const ports = {
    async useCookie(cookie) { calls.push(['cookie', cookie]); },
    async draftAction(...args) { calls.push(['draft', ...args]); },
    setStage(stage) { calls.push(['stage', stage]); },
    async checkPublication() { calls.push(['publication']); return { status: () => 200 }; },
  };
  return { calls, run: () => verifyEditorialReview(page, { ...inputs, restored: record }, ports) };
}

test('submission and approval require confirmation and preserve identity changes', async () => {
  const f = fixture();
  await f.run();
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'cookie'), [['cookie', 'author'], ['cookie', 'editor'], ['cookie', null], ['cookie', 'editor']]);
  for (const [label, button] of [['Confirmo a submissão da revisão salva.', 'Enviar para revisão'], ['Confirmo a decisão sobre a revisão submetida.', 'Aprovar revisão']]) {
    assert.ok(f.calls.findIndex(([kind, name]) => kind === 'check' && name === label) < f.calls.findIndex(([kind, name]) => kind === 'click' && name === button));
  }
  assert.equal(f.calls.filter(([kind]) => kind === 'publication').length, 1);
});

test('enabled controls or an incorrect approval fail before publication', async () => {
  for (const options of [{ enabled: true }, { wrongDecision: true }]) {
    const f = fixture(options);
    await assert.rejects(f.run());
    assert.ok(!f.calls.some(([kind]) => kind === 'publication'));
  }
});

test('malformed restored snapshot or retained image cannot pass the proof', async () => {
  for (const record of [{ ...restored, id: '42' }, { ...restored, body: null }, { ...restored, body: [{ blockType: 'image' }] }]) {
    const f = fixture({ record });
    await assert.rejects(f.run());
    assert.ok(!f.calls.some(([kind]) => kind === 'publication'));
  }
});

test('private preview must disappear when identity is removed', async () => {
  const f = fixture({ leak: true });
  await assert.rejects(f.run());
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'cookie').at(-1), ['cookie', null]);
});
