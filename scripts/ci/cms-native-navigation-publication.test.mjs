import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyRecoveredPublication } from './cms-native-navigation-publication.mts';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

const heading = { blockType: 'heading', text: 'Texto preservado', level: 'h2' };
const published = { id: 42, publishedRevision: 4, slug: 'fixture' };
const recovered = { id: 42, revision: 2, reviewRound: 0, reviewState: 'editing', body: [heading] };
function fixture({ repair = recovered, receipt = published, disabled = true, round = 1 } = {}) {
  const calls = [];
  const responses = [{}, repair, {}, {}, {}, published, receipt];
  let index = 0;
  let submissions = 0;
  function locator(name) {
    return {
      async fill(value) { calls.push(['fill', name, value]); },
      async click() { calls.push(['click', name]); },
      async check() { calls.push(['check', name]); },
      async count() { return 0; },
      async isDisabled() { return disabled; },
      async inputValue() { return 'Texto preservado'; },
      async innerText() { return 'indisponíveis: 2. fixture'; },
      filter(options) { calls.push(['filter', options.hasText]); return this; },
      async waitFor() {},
    };
  }
  const page = {
    getByLabel: locator, locator, getByRole: (role, options) => locator(options.name),
    async waitForResponse(predicate) {
      const data = responses[index++];
      calls.push(['response']);
      const result = { url: () => origin + '/api/ntc/admin/drafts', status: () => 200, json: async () => data };
      assert.ok(predicate(result));
      assert.ok(!predicate({ ...result, url: () => result.url() + '-other' }));
      return result;
    },
  };
  const ports = {
    async useCookie(cookie) { calls.push(['cookie', cookie]); },
    async inspectRights(status) { calls.push(['inspect', status]); },
    async decideRights(name, rights) { calls.push(['rights', name, rights]); },
    async draftAction(...args) { calls.push(['draft', ...args]); },
    setStage(stage) { calls.push(['stage', stage]); },
    async post(data) {
      calls.push(['post', data]);
      const reviewRound = data.command === 'submit' ? round + submissions++ : 0;
      return { status: () => 200, json: async () => ({ reviewRound }) };
    },
  };
  return { calls, run: () => verifyRecoveredPublication(page, { editor: 'editor', administrator: 'admin', slug: 'fixture', heading, original: { revision: 1 } }, ports) };
}

test('recovery, return and publication require confirmation and preserve review rounds', async () => {
  const f = fixture();
  assert.deepEqual((await f.run()).publishedBody, published);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'cookie').map(([, cookie]) => cookie), ['editor', 'admin', 'editor', 'admin', 'editor']);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'post').map(([, data]) => data), [
    { command: 'submit', id: 42, revision: 2, round: 0 },
    { command: 'decide', id: 42, revision: 2, round: 1, decision: 'approve' },
    { command: 'submit', id: 42, revision: 2, round: 1 },
    { command: 'decide', id: 42, revision: 2, round: 2, decision: 'approve' },
  ]);
  for (const [label, name] of [['Confirmo a remoção das referências indisponíveis.', 'Recuperar como nova revisão'], ['Confirmo a devolução da revisão aprovada.', 'Devolver para edição'], ['Confirmo a publicação experimental desta revisão.', 'Publicar revisão aprovada']]) {
    const check = f.calls.findIndex(([kind, value]) => kind === 'check' && value === label);
    const click = f.calls.findIndex(([kind, value]) => kind === 'click' && value === name);
    assert.ok(check >= 0 && click > check);
  }
});

test('invalid recovery cannot proceed to rights restoration or publication', async () => {
  for (const repair of [null, { ...recovered, revision: 1 }, { ...recovered, body: [] }, { ...recovered, reviewState: 'approved' }]) {
    const f = fixture({ repair });
    await assert.rejects(f.run());
    assert.ok(!f.calls.some(([kind]) => kind === 'rights' || kind === 'post'));
  }
});

test('enabled controls and invalid review rounds fail before the corresponding write', async () => {
  const f = fixture({ disabled: false });
  await assert.rejects(f.run());
  assert.ok(!f.calls.some(([kind]) => kind === 'check'));
  const g = fixture({ round: 0 });
  await assert.rejects(g.run());
  assert.equal(g.calls.filter(([kind]) => kind === 'post').length, 1);
});

test('a different publication receipt is rejected', async () => {
  await assert.rejects(fixture({ receipt: { ...published, publishedRevision: 5 } }).run());
});
