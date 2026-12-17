import assert from 'node:assert/strict';
import test from 'node:test';
import { readContentPage, proveContentReadHttp } from './native-content-read-http-ci.mts';

test('content pagination validates the response boundary', () => {
  assert.deepEqual(readContentPage({ docs: [{ id: 1 }], next: 1 }), { docs: [{ id: 1 }], next: 1 });
  assert.deepEqual(readContentPage({ docs: [], next: null }), { docs: [], next: null });
  for (const body of [null, [], {}, { docs: [], next: 0 }, { docs: [], next: '2' }, { docs: [], next: 1.5 }, { docs: {}, next: null }]) {
    assert.throws(() => readContentPage(body));
  }
});

test('anonymous access must be rejected before authenticated queries', async () => {
  const calls = [];
  const sessions = { password: 'password', author: 'author', editor: 'editor', administrator: 'admin', owners: { editor: 2 } };
  const record = { id: 1, title: 'fixture', status: 'draft' };
  await assert.rejects(proveContentReadHttp(async (path, options) => {
    calls.push({ path, options });
    return { status: 200, headers: {}, json: { docs: [] } };
  }, sessions, { own: record, foreign: record, draft: record, categories: [] }));
  assert.deepEqual(calls, [{ path: '/api/ntc/admin/content', options: { headers: {}, data: { collection: 'entries', after: 0 } } }]);
});
