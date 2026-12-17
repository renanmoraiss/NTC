import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEditorialVisibility,
  createRecoveryReader,
  dropBeforeWrite,
  createLostWriteProbe,
  assertDistinctSessionBindings,
  verifyInterruptedEditorialWrites,
} from './cms-native-navigation-recovery.mts';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

const before = { revision: 7, title: 'Original', body: [{ fixture: true }] };
const after = { ...before, revision: 8, title: 'Alterado' };

test('visibility changes dispatch the same event and remove the temporary override', async () => {
  const events = [];
  const document = Object.create({ visibilityState: 'visible' });
  document.dispatchEvent = (event) => events.push([event.type, document.visibilityState]);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  try {
    const visibility = createEditorialVisibility({
      async evaluate(callback, hidden) { callback(hidden); },
    });
    await visibility(true);
    assert.equal(document.visibilityState, 'hidden');
    await visibility(false);
    assert.equal(Object.hasOwn(document, 'visibilityState'), false);
    assert.deepEqual(events, [['visibilitychange', 'hidden'], ['visibilitychange', 'visible']]);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('recovery reads the full document and rejects wrong status or invalid revision and title', async () => {
  for (const [status, body] of [[200, before], [403, before], [200, null], [200, { ...before, revision: '7' }], [200, { ...before, title: null }]]) {
    const read = createRecoveryReader({
      async post(url, options) {
        assert.equal(url, origin + '/api/ntc/admin/drafts');
        assert.deepEqual(options, { headers: { Origin: origin }, data: { command: 'get', slug: 'fixture' } });
        return { status: () => status, json: async () => body };
      },
    }, 'fixture');
    if (status === 200 && body === before) assert.deepEqual(await read(), before);
    else await assert.rejects(read());
  }
});

function route(calls, body = after, status = 200) {
  return {
    async fetch(options) {
      calls.push(['fetch', options]);
      return { status: () => status, json: async () => body };
    },
    async abort(code) { calls.push(['abort', code]); },
  };
}

test('before-send failure never submits; lost response submits once without retries', async () => {
  const calls = [];
  await dropBeforeWrite(route(calls));
  assert.deepEqual(calls, [['abort', 'failed']]);
  calls.length = 0;
  const probe = createLostWriteProbe();
  await probe.dropAfter(route(calls));
  assert.deepEqual(calls, [['fetch', { maxRedirects: 0, maxRetries: 0 }], ['abort', 'failed']]);
  assert.deepEqual(probe.confirm(before, 'Alterado'), after);
  await probe.dropAfter(route(calls));
  assert.throws(() => probe.confirm(before, 'Alterado'));
});

test('lost-response probe rejects unconfirmed commits, stale revisions and mismatched titles', async () => {
  for (const [body, status] of [[after, 403], [before, 200], [{ ...after, title: 'Outro' }, 200]]) {
    const probe = createLostWriteProbe();
    await probe.dropAfter(route([], body, status));
    assert.throws(() => probe.confirm(before, 'Alterado'));
  }
});

test('interception aborts even if fetching or validating the response fails', async () => {
  const calls = [];
  const invalid = route(calls, null);
  await assert.rejects(createLostWriteProbe().dropAfter(invalid));
  assert.equal(calls.at(-1)[0], 'abort');
  const failed = { ...route(calls), async fetch() { throw new Error('fixture'); } };
  await assert.rejects(createLostWriteProbe().dropAfter(failed));
  assert.deepEqual(calls.at(-1), ['abort', 'failed']);
});

test('distinct session bindings must both be nonempty strings', () => {
  assert.doesNotThrow(() => assertDistinctSessionBindings({ binding: 'one' }, { binding: 'two' }));
  for (const [a, b] of [
    [null, { binding: 'two' }],
    [{}, { binding: 'two' }],
    [{ binding: 'one' }, { binding: 'one' }],
    [{ binding: 'one' }, { binding: '' }],
    [{ binding: 1 }, { binding: 'two' }],
  ]) assert.throws(() => assertDistinctSessionBindings(a, b));
});

test('interrupted write proof removes the interception even when the UI fails', async () => {
  const calls = [];
  const locator = {
    async fill() {},
    async click() { throw new Error('synthetic UI failure'); },
  };
  const page = {
    getByRole() { return locator; },
    getByLabel() { return locator; },
    locator() { return locator; },
    async route(path, handler) { calls.push(['route', path, handler]); },
    async unroute(path, handler) { calls.push(['unroute', path, handler]); },
  };
  await assert.rejects(verifyInterruptedEditorialWrites(page, before, {
    async readRecovery() { throw new Error('unexpected read'); },
    setStage() {},
  }), /synthetic UI failure/);
  assert.deepEqual(calls, [
    ['route', origin + '/api/ntc/admin/drafts', dropBeforeWrite],
    ['unroute', origin + '/api/ntc/admin/drafts', dropBeforeWrite],
  ]);
});
