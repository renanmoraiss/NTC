import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNativeMediaRightsActions,
  createPublicationHistoryQuery,
} from './cms-native-navigation-rights.mts';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

function fixture({ status = 200, rights = 'restricted', disabled = true } = {}) {
  const calls = [];
  const response = {
    url: () => origin + '/api/ntc/admin/media/rights',
    status: () => status,
    json: async () => ({ rights }),
    request: () => ({ postDataJSON: () => ({}) }),
  };
  function locator(name) {
    return {
      async click() { calls.push(['click', name]); },
      async fill(value) { calls.push(['fill', name, value]); },
      async check() { calls.push(['check', name]); },
      async isDisabled() { calls.push(['disabled', name]); return disabled; },
      filter(options) { calls.push(['filter', name, options]); return this; },
      async waitFor(options) { calls.push(['wait', name, options]); },
    };
  }
  const page = {
    async waitForResponse(predicate) {
      calls.push('response');
      assert.ok(predicate(response));
      assert.ok(!predicate({ ...response, url: () => 'https://outside.invalid/api/ntc/admin/media/rights' }));
      return response;
    },
    getByLabel: locator,
    getByRole: (role, options) => locator([role, options]),
    locator,
  };
  return { calls, ...createNativeMediaRightsActions(page, 42) };
}

test('rights lookup subscribes before click and only displays successful records', async () => {
  for (const status of [200, 404]) {
    const f = fixture({ status });
    await f.inspectRights(status);
    assert.deepEqual(f.calls, [
      ['fill', 'ID da mídia', '42'],
      'response',
      ['click', ['button', { name: 'Consultar imagem' }]],
      ...(status === 200 ? [['wait', '[data-ntc-media-rights-record]', { state: 'visible' }]] : []),
    ]);
  }
});

test('rights change requires explicit confirmation and verifies returned rights', async () => {
  const f = fixture();
  await f.decideRights('Retirar da biblioteca', 'restricted');
  const button = ['button', { name: 'Retirar da biblioteca', exact: true }];
  assert.deepEqual(f.calls, [
    ['disabled', button],
    ['check', 'Confirmo a alteração da disponibilidade desta imagem.'],
    'response',
    ['click', button],
    ['filter', '[data-ntc-media-rights-status]', { hasText: 'Disponibilidade atualizada.' }],
    ['wait', '[data-ntc-media-rights-status]', undefined],
  ]);
});

test('wrong rights, unexpected HTTP status and already enabled controls fail closed', async () => {
  for (const options of [{ rights: 'authorized' }, { status: 403 }, { disabled: false }]) {
    const f = fixture(options);
    await assert.rejects(f.decideRights('Retirar da biblioteca', 'restricted'));
    assert.ok(!f.calls.some((call) => Array.isArray(call) && call[0] === 'wait'));
    if (options.disabled === false) assert.equal(f.calls.length, 1);
  }
});

test('publication history matches only the intended endpoint and command before clicking', async () => {
  const calls = [];
  const url = origin + '/api/ntc/admin/drafts';
  const response = (body, address = url, status = 200) => ({
    url: () => address,
    status: () => status,
    json: async () => ({ docs: [] }),
    request: () => ({ postDataJSON: () => body }),
  });
  const selected = response({ command: 'publication-history' });
  const query = createPublicationHistoryQuery({
    async waitForResponse(predicate) {
      calls.push('response');
      for (const value of [null, {}, 'publication-history', { command: 'update' }]) {
        assert.equal(predicate(response(value)), false);
      }
      assert.equal(predicate(response({ command: 'publication-history' }, url + '-other')), false);
      assert.equal(predicate(selected), true);
      return selected;
    },
  });
  const button = { async click() { calls.push('click'); } };
  assert.equal(await query(button, 200), selected);
  assert.deepEqual(calls, ['response', 'click']);
  await assert.rejects(query(button, 403));
});
