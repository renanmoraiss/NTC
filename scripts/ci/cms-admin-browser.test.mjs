import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminPresentationVerifier } from './cms-admin-browser.mts';

const origin = 'http://127.0.0.1:3200';
function fixture() {
  const calls = [];
  const routes = {};
  let current;
  let listener;
  const texts = {
    '[data-ntc-brand="login"]': 'NTC / UNIFEI',
    '#ntc-admin-intro-heading': 'Gestão de conteúdo',
    text: ' NTC ',
  };
  function locator(selector) {
    return {
      filter(options) {
        assert.deepEqual(options, { visible: true });
        return this;
      },
      first() { return this; },
      locator,
      async waitFor(options) {
        assert.deepEqual(options, { state: 'visible' });
        calls.push(['visible', selector]);
      },
      async textContent() { return texts[selector] ?? null; },
      async getAttribute(name) { return name === 'lang' ? 'pt-BR' : 'NTC'; },
      async count() { return 0; },
    };
  }
  const page = {
    on(event, handler) { assert.equal(event, 'pageerror'); listener = handler; },
    setDefaultTimeout(value) { assert.equal(value, 30000); },
    setDefaultNavigationTimeout(value) { assert.equal(value, 120000); },
    async goto(url) { current = url; calls.push(['goto', url]); return { status: () => 200 }; },
    url: () => current,
    async title() { return 'NTC / UNIFEI'; },
    locator,
    getByText(text, options) {
      assert.equal(text, 'Ambiente experimental');
      assert.deepEqual(options, { exact: true });
      return locator(text);
    },
    async waitForFunction(predicate) { assert.equal(typeof predicate, 'function'); },
  };
  const context = {
    async route(pattern, handler) { assert.equal(pattern, '**/*'); routes.http = handler; },
    async routeWebSocket(pattern, handler) { assert.equal(pattern, '**/*'); routes.ws = handler; },
    async newPage() { return page; },
    async addCookies(cookies) { calls.push(['cookies', cookies]); },
  };
  const browser = {
    async newContext(options) {
      assert.deepEqual(options, {
        viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'pt-BR',
      });
      return context;
    },
    async close() { calls.push('close'); },
  };
  const verify = createAdminPresentationVerifier(async (options) => {
    assert.deepEqual(options, { headless: true });
    calls.push('launch');
    return browser;
  });
  return { calls, routes, page, verify, error: () => listener() };
}

test('anonymous login precedes authenticated dashboard and closes the browser', async () => {
  const f = fixture();
  await f.verify('payload-token=fixture');
  assert.deepEqual(f.calls.filter((call) => Array.isArray(call) && ['goto', 'cookies'].includes(call[0])), [
    ['goto', origin + '/admin/login'],
    ['cookies', [{ name: 'payload-token', value: 'fixture', url: origin, httpOnly: true, sameSite: 'Lax' }]],
    ['goto', origin + '/admin'],
  ]);
  assert.equal(f.calls.at(-1), 'close');
});

test('HTTP and WebSocket traffic preserve local origin restrictions', async () => {
  const f = fixture();
  await f.verify('payload-token=fixture');
  const decisions = [];
  for (const url of [origin + '/admin', 'https://external.invalid/']) {
    await f.routes.http({ request: () => ({ url: () => url }), abort: async () => decisions.push('abort'), continue: async () => decisions.push('continue') });
  }
  for (const url of ['ws://127.0.0.1:3200/', 'ws://external.invalid/']) {
    f.routes.ws({ url: () => url, connectToServer: () => decisions.push('connect'), close: () => decisions.push('close') });
  }
  assert.deepEqual(decisions, ['continue', 'abort', 'connect', 'close']);
});

test('invalid cookie cannot launch the browser', async () => {
  const f = fixture();
  for (const cookie of ['', 'payload-token=', 'other=fixture']) await assert.rejects(f.verify(cookie));
  assert.deepEqual(f.calls, []);
});

test('browser errors omit underlying data and preserve the failed stage and cleanup', async () => {
  const f = fixture();
  f.page.goto = async () => { f.error(); throw new Error('sensitive-sentinel'); };
  await assert.rejects(f.verify('payload-token=fixture'), (error) => {
    assert.equal(error.message, 'Regressão visual administrativa: login anônimo; erros JS: 1');
    return true;
  });
  assert.equal(f.calls.at(-1), 'close');
});
