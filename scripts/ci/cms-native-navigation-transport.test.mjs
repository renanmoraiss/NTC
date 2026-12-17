import assert from 'node:assert/strict';
import test from 'node:test';
import {
  installNativeNavigationTransport,
  nativeNavigationOrigin,
} from './cms-native-navigation-transport.mts';

function fixture() {
  const calls = [];
  const handlers = {};
  const context = {
    async route(pattern, handler) {
      assert.equal(pattern.source, '.*');
      handlers.http = handler;
      calls.push('route');
    },
    async routeWebSocket(pattern, handler) {
      assert.equal(pattern, '**/*');
      handlers.socket = handler;
      calls.push('socket');
    },
    async clearCookies() {
      calls.push('clear');
    },
    async addCookies(cookies) {
      calls.push(cookies);
    },
  };
  return { calls, handlers, context };
}

test('local HTTP boundary preserves exact scheme, host and port', async () => {
  const f = fixture();
  await installNativeNavigationTransport(f.context);
  for (const [url, expected] of [
    [nativeNavigationOrigin, 'continue'],
    [nativeNavigationOrigin + '/admin', 'continue'],
    ['https://127.0.0.1:3201/admin', 'abort'],
    ['http://127.0.0.1:32010/admin', 'abort'],
    ['http://127.0.0.1:3201.example.invalid/', 'abort'],
    ['http://127.0.0.1:3201@outside.invalid/', 'abort'],
  ]) {
    const decisions = [];
    await f.handlers.http({
      request: () => ({ url: () => url }),
      continue: async () => decisions.push('continue'),
      abort: async () => decisions.push('abort'),
    });
    assert.deepEqual(decisions, [expected]);
  }
});

test('WebSocket permits only the fixture host and port', async () => {
  const f = fixture();
  await installNativeNavigationTransport(f.context);
  for (const [url, expected] of [
    ['ws://127.0.0.1:3201/', 'connect'],
    ['ws://127.0.0.1:3200/', 'close'],
    ['ws://outside.invalid/', 'close'],
  ]) {
    const decisions = [];
    f.handlers.socket({
      url: () => url,
      connectToServer: () => decisions.push('connect'),
      close: () => decisions.push('close'),
    });
    assert.deepEqual(decisions, [expected]);
  }
});

test('cookie switching clears the previous identity and preserves strict attributes', async () => {
  const f = fixture();
  const useCookie = await installNativeNavigationTransport(f.context);
  await useCookie('ntc-native-ci-token=fixture');
  await useCookie(null);
  assert.deepEqual(f.calls, [
    'route',
    'socket',
    'clear',
    [{ name: 'ntc-native-ci-token', value: 'fixture', url: nativeNavigationOrigin, httpOnly: true, sameSite: 'Strict' }],
    'clear',
  ]);
});

test('wrong cookie prefix is rejected after clearing previous credentials', async () => {
  const f = fixture();
  const useCookie = await installNativeNavigationTransport(f.context);
  await assert.rejects(useCookie('other=fixture'));
  assert.deepEqual(f.calls, ['route', 'socket', 'clear']);
});
