import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyNativeNavigationAccess, verifyOperationalRoutesClosed } from './cms-native-navigation-access.mts';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

const inputs = {
  password: 'password-only',
  administrator: 'administrator',
  editor: 'editor',
  author: 'author',
  content: { own: { id: 1 }, draft: { id: 2 }, foreign: { id: 3 } },
};
const preview = origin + '/ntc-admin-preview';
const admin = origin + '/ntc-native-admin';
function fixture({ cache = 'no-store', leakUsers = false, leakForeign = false, overflow = false } = {}) {
  const calls = [];
  let identity = null;
  let current = preview;
  let collections = 0;
  let records = 0;
  const authenticated = () => identity !== null && identity !== inputs.password;
  function locator(selector) {
    return {
      async count() {
        if (selector === '[data-collection]') return collections;
        if (selector === '[data-collection="users"]') return collections === 11 || leakUsers ? 1 : 0;
        if (selector === 'a[href*="/admin/collections"]') return 0;
        if (selector === '[data-ntc-native-dashboard]') return current === admin ? 1 : 0;
        if (selector === '[data-ntc-record]') return records;
        if (selector === '[data-ntc-record="1"]' || selector === '[data-ntc-record="2"]') return 1;
        if (selector === '[data-ntc-record="3"]') return identity === inputs.author && !leakForeign ? 0 : 1;
        throw Error('Unexpected selector: ' + selector);
      },
      async waitFor() {},
      async getAttribute(name) {
        assert.equal(selector, 'html');
        assert.equal(name, 'lang');
        return 'pt';
      },
    };
  }
  const page = {
    async goto(url) {
      calls.push(['goto', url]);
      current = url === admin && !authenticated() ? preview : url;
      return { status: () => 200, headers: () => ({ 'cache-control': cache }) };
    },
    async waitForURL(url) { assert.equal(current, url); },
    getByRole(role, options) {
      assert.equal(role, 'heading');
      assert.deepEqual(options, { name: 'Gestão de conteúdo' });
      return locator(role);
    },
    locator,
    async evaluate(predicate) { assert.equal(typeof predicate, 'function'); return !overflow; },
    async title() { return 'NTC / UNIFEI'; },
  };
  const ports = {
    async useCookie(cookie) { calls.push(['cookie', cookie]); identity = cookie; },
    async refresh(expected) {
      calls.push(['refresh', expected]);
      assert.equal(expected, authenticated() ? 200 : identity ? 403 : 401);
      collections = authenticated() ? identity === inputs.administrator ? 11 : 10 : 0;
    },
    async readRecords(expected) {
      assert.equal(expected, 200);
      calls.push(['records', identity]);
      records = identity === inputs.author ? 2 : 3;
    },
    setStage(stage) { calls.push(['stage', stage]); },
  };
  return { calls, run: () => verifyNativeNavigationAccess(page, inputs, ports) };
}

test('anonymous, password-only and three MFA roles preserve the navigation sequence', async () => {
  const f = fixture();
  await f.run();
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'stage').map(([, stage]) => stage), [
    'shell anônimo', 'senha sem MFA', 'três papéis com MFA', 'layout móvel',
    'recusa limpa metadados anteriores', 'painel nativo sem sessão',
    'painel nativo com senha isolada', 'painel nativo autenticado',
  ]);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'refresh').map(([, status]) => status), [401, 403, 200, 200, 200, 401, 200, 200, 200]);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'records').map(([, role]) => role), ['administrator', 'editor', 'author']);
});

test('missing private cache control fails before authentication', async () => {
  const f = fixture({ cache: 'public' });
  await assert.rejects(f.run());
  assert.deepEqual(f.calls, [['stage', 'shell anônimo'], ['goto', preview]]);
});

test('role-specific leaks of users or foreign records fail the proof', async () => {
  await assert.rejects(fixture({ leakUsers: true }).run());
  await assert.rejects(fixture({ leakForeign: true }).run());
});

test('mobile overflow prevents the authenticated dashboard proof', async () => {
  const f = fixture({ overflow: true });
  await assert.rejects(f.run());
  assert.deepEqual(f.calls.at(-1), ['stage', 'layout móvel']);
});

test('operational routes remain closed after revocation and author authentication', async () => {
  const calls = [];
  const page = { locator: () => ({ async count() { return 0; } }) };
  const ports = {
    async useCookie(cookie) { calls.push(['cookie', cookie]); },
    async readRecords(status) { assert.equal(status, 401); },
    async get(url, options) {
      assert.deepEqual(options, { headers: { Origin: origin } });
      calls.push(['get', url]);
      return { status: () => 404 };
    },
    setStage() {},
  };
  await verifyOperationalRoutesClosed(page, 'author', ports);
  assert.deepEqual(calls.slice(0, 2), [['cookie', null], ['cookie', 'author']]);
  assert.equal(calls.filter(([kind]) => kind === 'get').length, 7);
  await assert.rejects(verifyOperationalRoutesClosed(page, 'author', {
    ...ports, async get() { return { status: () => 200 }; },
  }));
});
