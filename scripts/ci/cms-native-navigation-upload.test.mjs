import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyNativePrivateUpload } from './cms-native-navigation-upload.mts';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

const imageBytes = Buffer.from('synthetic fixture');
const clean = { id: 42, sha256: 'a'.repeat(64), status: 'published', rights: 'authorized' };

function fixture({ body = clean, statuses = [201, 401], uncleared = false, receiptCount = 0 } = {}) {
  const calls = [];
  let index = 0;
  function locator(name) {
    return {
      async fill(value) { calls.push(['fill', name, value]); },
      async setInputFiles(file) { calls.push(['file', name, file]); },
      async click() { calls.push('click'); },
      filter(options) { calls.push(['filter', options.hasText]); return this; },
      async waitFor() { calls.push('visible'); },
      async innerText() { return 'disponível para utilização editorial'; },
      async inputValue() { return uncleared ? 'not-cleared' : ''; },
      async count() { return receiptCount; },
    };
  }
  const page = {
    getByLabel: locator,
    getByRole: (role, options) => locator([role, options]),
    locator,
    async waitForResponse(predicate) {
      calls.push('response');
      const status = statuses[index++];
      const result = { url: () => origin + '/api/ntc/admin/media/upload', status: () => status, json: async () => body };
      assert.ok(predicate(result));
      assert.ok(!predicate({ ...result, url: () => result.url() + '-other' }));
      assert.ok(!predicate({ ...result, url: () => 'https://outside.invalid/api/ntc/admin/media/upload' }));
      return result;
    },
  };
  const useCookie = async (cookie) => { assert.equal(cookie, null); calls.push('clear-cookie'); };
  return { calls, run: () => verifyNativePrivateUpload(page, useCookie, imageBytes) };
}

test('private upload succeeds, clears identity, then verifies anonymous denial', async () => {
  const f = fixture();
  assert.deepEqual(await f.run(), { id: 42, sha256: clean.sha256 });
  assert.deepEqual(f.calls.filter((call) => typeof call === 'string'), [
    'response', 'click', 'visible', 'clear-cookie', 'response', 'click', 'visible',
  ]);
  assert.deepEqual(f.calls.filter((call) => Array.isArray(call) && call[0] === 'file'), [
    ['file', 'Arquivo de imagem privada', { name: 'synthetic.png', mimeType: 'image/png', buffer: imageBytes }],
    ['file', 'Arquivo de imagem privada', { name: 'synthetic.png', mimeType: 'image/png', buffer: imageBytes }],
  ]);
});

test('invalid receipts do not proceed to the anonymous operation', async () => {
  for (const body of [null, [], {}, { ...clean, id: 0 }, { ...clean, id: '42' }, { ...clean, sha256: '' }, { ...clean, rights: 'restricted' }, { ...clean, status: 'draft' }]) {
    const f = fixture({ body });
    await assert.rejects(f.run());
    assert.ok(!f.calls.includes('clear-cookie'));
  }
});

test('unexpected success or denial HTTP statuses fail closed', async () => {
  for (const statuses of [[200, 401], [201, 200]]) {
    await assert.rejects(fixture({ statuses }).run());
  }
});

test('unremoved form values or a lingering receipt fail the proof', async () => {
  await assert.rejects(fixture({ uncleared: true }).run());
  await assert.rejects(fixture({ receiptCount: 1 }).run());
});
