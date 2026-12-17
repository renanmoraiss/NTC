import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeMediaUploadAdapter, privateUploadPath } from './native-media-upload.mts';

class SessionDenied extends Error {}
const context = { admissionKey: Buffer.alloc(32, 7) };
const options = { config: {}, cacheKey: 'fixture', mfaContext: context };
const actor = { id: 42 };
const client = {};
function request(signal, body = Buffer.from('abc')) {
  return new Request('http://127.0.0.1:3201' + privateUploadPath, {
    method: 'POST',
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': '3',
      'x-ntc-media-title': 'Imagem',
      'x-ntc-media-alt': 'Imagem',
      cookie: 'fixture',
    },
    signal,
    body,
    duplex: 'half',
  });
}
function fixture({ enabled = true, check = true, store = true } = {}) {
  const calls = [];
  const payload = {};
  const ports = {
    enabled: () => enabled,
    async load(input) {
      assert.deepEqual(input, { config: options.config, key: options.cacheKey });
      calls.push('load');
      return payload;
    },
    async admit(instance, key) {
      assert.equal(instance, payload);
      assert.equal(key, context.admissionKey);
      calls.push('admit');
      return true;
    },
    readToken: (cookie) => cookie,
    SessionDenied,
    createMfa(instance, actualContext) {
      assert.equal(instance, payload);
      assert.equal(actualContext, context);
      return {
        async authorize(token, action, resource, work) {
          assert.equal(token, 'fixture');
          assert.equal(action, 'media.ingest');
          assert.equal(resource, undefined);
          calls.push(work ? 'write-authority' : 'check-authority');
          return work ? (store ? work(client, actor) : false) : check;
        },
      };
    },
    async ingest(actualClient, actualActor, input) {
      assert.equal(actualClient, client);
      assert.equal(actualActor, actor);
      assert.deepEqual(input, { title: 'Imagem', alt: 'Imagem', bytes: Buffer.from('abc') });
      calls.push('ingest');
      return { status: 201, body: { id: 1 } };
    },
    async audit(instance, action, outcome) {
      assert.equal(instance, payload);
      calls.push([action, outcome]);
    },
  };
  const dispatch = createNativeMediaUploadAdapter(ports);
  return { calls, ports, run: (req = request()) => dispatch(req, options) };
}

test('upload composes admission, precheck and a separate authorized storage callback', async () => {
  const f = fixture();
  const result = await f.run();
  assert.equal(result.status, 201);
  assert.deepEqual(await result.json(), { id: 1 });
  assert.deepEqual(f.calls, ['load', 'admit', 'check-authority', 'write-authority', 'ingest']);
});

test('closed fixture, invalid precheck and revoked write authority prevent ingestion', async () => {
  const disabled = fixture({ enabled: false });
  assert.equal((await disabled.run()).status, 404);
  assert.deepEqual(disabled.calls, []);
  const denied = fixture({ check: 'true' });
  assert.equal((await denied.run()).status, 403);
  assert.deepEqual(denied.calls, ['load', 'admit', 'check-authority', ['http.denial', 'denied']]);
  const revoked = fixture({ store: false });
  assert.equal((await revoked.run()).status, 403);
  assert.deepEqual(revoked.calls, [
    'load', 'admit', 'check-authority', 'write-authority', ['http.denial', 'denied'],
  ]);
});

test('cancellation during transfer never reaches the storage authority', { timeout: 2000 }, async () => {
  const f = fixture();
  const controller = new AbortController();
  let started;
  const reading = new Promise((resolve) => { started = resolve; });
  const stream = new ReadableStream({
    pull() {
      started();
      return new Promise(() => {});
    },
  }, { highWaterMark: 0 });
  const result = f.run(request(controller.signal, stream));
  await reading;
  controller.abort();
  assert.equal((await result).status, 400);
  assert.deepEqual(f.calls, ['load', 'admit', 'check-authority']);
  assert.equal((await fixture().run()).status, 201);
});

test('invalid storage result is not returned as a successful upload', async () => {
  const f = fixture();
  f.ports.ingest = async () => true;
  const result = await f.run();
  assert.equal(result.status, 500);
  assert.deepEqual(await result.json(), { error: 'authentication_failed' });
  assert.deepEqual(f.calls.at(-1), ['http.error', 'error']);
});
