import assert from 'node:assert/strict';
import test from 'node:test';
import { runPrivateUpload, privateUploadPath } from './native-media-upload-core.mts';
import { createNativeUploadAuthority } from './native-media-upload-authority.mts';

class SessionDenied extends Error {}
const headers = {
  'content-type': 'application/octet-stream', 'content-length': '3',
  'x-ntc-media-title': 'Imagem', 'x-ntc-media-alt': 'Imagem', cookie: 'fixture',
};
function request(signal, body = Buffer.from('abc')) {
  return new Request('http://127.0.0.1:3201' + privateUploadPath, {
    method: 'POST', headers, signal, body, duplex: 'half',
  });
}
function fixture({ admit = true, check = true } = {}) {
  const calls = [];
  const deps = {
    enabled: true, SessionDenied,
    async load() { calls.push('load'); return {}; },
    async admit() { calls.push('admit'); return admit; },
    readToken() { calls.push('token'); return 'fixture'; },
    authority() {
      return createNativeUploadAuthority({
        async check() { calls.push('check'); return check; },
        async store() { calls.push('store'); return { status: 201, body: { id: 1 } }; },
      });
    },
    async audit(_, action, outcome) { calls.push([action, outcome]); },
  };
  return { calls, deps, run: (req) => runPrivateUpload(req, deps) };
}

test('admission and authority reject non-boolean grants', async () => {
  for (const value of [1, 'true', {}, [], null, undefined]) {
    const f = fixture();
    f.deps.admit = async () => value;
    assert.equal((await f.run(request())).status, 429);
    assert.deepEqual(f.calls, ['load']);
    const denied = fixture();
    denied.deps.authority = () => ({ check: async () => value, store: async () => assert.fail('unexpected write') });
    assert.equal((await denied.run(request())).status, 403);
    assert.deepEqual(denied.calls.at(-1), ['http.denial', 'denied']);
  }
});

test('an already cancelled request does not load the authority', async () => {
  const controller = new AbortController();
  controller.abort();
  const f = fixture();
  assert.equal((await f.run(request(controller.signal))).status, 400);
  assert.deepEqual(f.calls, []);
});

test('cancellation interrupts pending body reads, prevents writes and releases both slots', { timeout: 2000 }, async () => {
  const start = [];
  const cancelled = [];
  function stalled(index) {
    const controller = new AbortController();
    let read;
    const reading = new Promise((resolve) => { read = resolve; });
    const stream = new ReadableStream({
      pull() { read(); return new Promise(() => {}); },
      cancel() { cancelled.push(index); },
    }, { highWaterMark: 0 });
    const f = fixture();
    start.push(reading);
    return { controller, f, result: f.run(request(controller.signal, stream)) };
  }
  const a = stalled(1);
  const b = stalled(2);
  await Promise.all(start);
  assert.equal((await fixture().run(request())).status, 429);
  a.controller.abort();
  b.controller.abort();
  for (const transfer of [a, b]) {
    const response = await transfer.result;
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'invalid_media' });
    assert.ok(!transfer.f.calls.includes('store'));
  }
  assert.deepEqual(cancelled.sort(), [1, 2]);
  assert.equal((await fixture().run(request())).status, 201);
});
