import assert from 'node:assert/strict';
import test from 'node:test';
import { assertNavigationBrowserInputs, verifyNativeNavigationBrowser } from './cms-native-navigation-browser.mts';

test('interactive navigation refuses nonlocal persistence before launching Chromium', async () => {
  const old = process.env.NTC_CMS_NAVIGATION_REVIEW;
  process.env.NTC_CMS_NAVIGATION_REVIEW = '1';
  let launched = false;
  try {
    await assert.rejects(verifyNativeNavigationBrowser({}, {
      isLocalPersistenceAllowed: () => false,
      async launch() { launched = true; throw Error('unexpected launch'); },
    }), /somente na fixture local/);
    assert.equal(launched, false);
  } finally {
    if (old === undefined) delete process.env.NTC_CMS_NAVIGATION_REVIEW;
    else process.env.NTC_CMS_NAVIGATION_REVIEW = old;
  }
});

function validInput() {
  const cookie = (name) => 'ntc-native-ci-token=' + name;
  return {
    password: cookie('password'), administrator: cookie('admin'),
    administratorOther: cookie('other'), expiryCookie: cookie('expiry'),
    editor: cookie('editor'), author: cookie('author'),
    content: { own: { id: 1 }, draft: { id: 2 }, foreign: { id: 3 }, media: { id: 4, alt: 'Fixture' } },
    async expireEditorialSession() {},
    async withPublicationHistoryFixture() {},
  };
}

test('fixture boundary validates the full navigation input without exposing values', () => {
  const input = validInput();
  assert.doesNotThrow(() => assertNavigationBrowserInputs(input));
  const invalid = [
    null, [], {},
    { ...input, password: 'private-invalid-cookie' },
    { ...input, administratorOther: input.administrator },
    { ...input, expiryCookie: 'ntc-native-ci-token=' },
    { ...input, expireEditorialSession: null },
    { ...input, withPublicationHistoryFixture: null },
    { ...input, content: { ...input.content, own: { id: 0 } } },
    { ...input, content: { ...input.content, media: { id: 4, alt: null } } },
  ];
  for (const value of invalid) {
    assert.throws(() => assertNavigationBrowserInputs(value), {
      message: 'Entrada inválida para a prova de navegação administrativa.',
    });
  }
});

test('invalid fixture input never launches the browser', async () => {
  const old = process.env.NTC_CMS_NAVIGATION_REVIEW;
  delete process.env.NTC_CMS_NAVIGATION_REVIEW;
  let launched = false;
  try {
    await assert.rejects(verifyNativeNavigationBrowser({}, {
      isLocalPersistenceAllowed: () => true,
      async launch() { launched = true; throw Error('unexpected launch'); },
    }), /Entrada inválida/);
    assert.equal(launched, false);
  } finally {
    if (old === undefined) delete process.env.NTC_CMS_NAVIGATION_REVIEW;
    else process.env.NTC_CMS_NAVIGATION_REVIEW = old;
  }
});

test('browser closes once when context setup fails and errors remain sanitized', async () => {
  const old = process.env.NTC_CMS_NAVIGATION_REVIEW;
  delete process.env.NTC_CMS_NAVIGATION_REVIEW;
  let closed = 0;
  try {
    await assert.rejects(verifyNativeNavigationBrowser(validInput(), {
      isLocalPersistenceAllowed: () => true,
      async launch(options) {
        assert.deepEqual(options, { headless: true });
        return {
          async newContext(options) {
            assert.equal(options.serviceWorkers, 'block');
            throw Error('synthetic sensitive detail');
          },
          async close() { closed++; },
        };
      },
    }), { message: 'Falha na navegação administrativa no Chromium: contexto' });
    assert.equal(closed, 1);
  } finally {
    if (old === undefined) delete process.env.NTC_CMS_NAVIGATION_REVIEW;
    else process.env.NTC_CMS_NAVIGATION_REVIEW = old;
  }
});
