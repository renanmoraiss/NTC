import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeNextOrigin, readNativeNextEnvironment } from './native-next-environment.mjs';

const allowed = {
  CI: 'true',
  GITHUB_ACTIONS: 'true',
  RUNNER_ENVIRONMENT: 'github-hosted',
  RUNNER_OS: 'Linux',
  NTC_CMS_PERSISTENCE_CI: '1',
  NTC_CMS_NATIVE_NEXT_CI: '1',
  NTC_CMS_PERSISTENCE_LABEL: 'ci-' + 'a'.repeat(32),
  NTC_CMS_NATIVE_NEXT_SECRET: 'b'.repeat(64),
  NTC_CMS_POC: '1',
  NTC_CMS_POC_DATABASE_URL: 'postgresql://ntc_cms_poc:synthetic@127.0.0.1:5432/ntc_cms_poc',
};

test('03B.2C.2: Next exige runner, banco e segredo descartáveis', () => {
  const result = readNativeNextEnvironment(allowed);
  assert.equal(result.origin, nativeNextOrigin);
  assert.equal(result.origin, 'http://127.0.0.1:3201');
  assert.equal(result.connectionString, allowed.NTC_CMS_POC_DATABASE_URL);
  assert.ok(result.secret === allowed.NTC_CMS_NATIVE_NEXT_SECRET);
});

for (const [key, value] of [
  ['CI', 'false'],
  ['GITHUB_ACTIONS', 'false'],
  ['RUNNER_ENVIRONMENT', 'self-hosted'],
  ['RUNNER_OS', 'Windows'],
  ['NTC_CMS_PERSISTENCE_CI', '0'],
  ['NTC_CMS_NATIVE_NEXT_CI', '0'],
  ['NTC_CMS_PERSISTENCE_LABEL', 'invalid'],
  ['NTC_CMS_NATIVE_NEXT_SECRET', 'invalid'],
  ['NTC_CMS_POC', '0'],
  ['NTC_CMS_POC_DATABASE_URL', 'postgresql://other:synthetic@127.0.0.1:5432/other'],
  ['VERCEL', '1'],
]) {
  test('03B.2C.2: rejeita ambiente alterado: ' + key, () => {
    assert.throws(() => readNativeNextEnvironment({ ...allowed, [key]: value }));
  });
}
