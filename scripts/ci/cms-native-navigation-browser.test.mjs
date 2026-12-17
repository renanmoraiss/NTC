import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyNativeNavigationBrowser } from './cms-native-navigation-browser.mts';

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
