import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mjs';

const localUrl = 'postgresql://ntc_cms_poc:example-only@127.0.0.1:5432/ntc_cms_poc';
const enabled = { NTC_CMS_POC: '1', NTC_CMS_POC_DATABASE_URL: localUrl };

test('aceita somente o banco local descartável autorizado', () => {
  assert.equal(readProbeEnvironment(enabled).connectionString, localUrl);
});

test('nega execução sem autorização explícita', () => {
  for (const flag of [undefined, '0', 'true']) {
    assert.throws(() => readProbeEnvironment({ ...enabled, NTC_CMS_POC: flag }));
  }
});

for (const [name, url] of [
  ['ausente', undefined],
  ['inválida', 'invalid'],
  ['remota', localUrl.replace('127.0.0.1', 'example.org')],
  ['porta diferente', localUrl.replace('5432', '5433')],
  ['banco diferente', localUrl.replace('/ntc_cms_poc', '/postgres')],
  ['usuário privilegiado', localUrl.replace('ntc_cms_poc:', 'postgres:')],
  ['sem senha', localUrl.replace(':example-only', '')],
  ['parâmetros', localUrl + '?options=unsafe'],
  ['fragmento', localUrl + '#fragment'],
  ['protocolo diferente', localUrl.replace('postgresql:', 'https:')],
]) {
  test('rejeita conexão ' + name, () => {
    assert.throws(() => readProbeEnvironment({ ...enabled, NTC_CMS_POC_DATABASE_URL: url }));
  });
}

test('não ecoa credenciais quando rejeita uma conexão', () => {
  const url = localUrl.replace('127.0.0.1', 'example.org');
  assert.throws(
    () => readProbeEnvironment({ ...enabled, NTC_CMS_POC_DATABASE_URL: url }),
    (error) => !error.message.includes('example-only'),
  );
});

const dockerLocal = {
  ...enabled,
  NTC_CMS_PERSISTENCE_LOCAL: '1',
  NTC_CMS_PERSISTENCE_LABEL: 'local-' + 'a'.repeat(32),
  NTC_CMS_POC_DATABASE_URL: `postgresql://ntc_cms_poc:${'b'.repeat(64)}@127.0.0.1:15433/ntc_cms_poc`,
};

test('persistência Docker local exige porta dedicada e credencial descartável', () => {
  assert.equal(isPersistenceFixtureAllowed(dockerLocal), true);
  assert.equal(
    readProbeEnvironment(dockerLocal).connectionString,
    dockerLocal.NTC_CMS_POC_DATABASE_URL,
  );
  assert.equal(isPersistenceFixtureAllowed(enabled), false);
  for (const url of [
    localUrl,
    dockerLocal.NTC_CMS_POC_DATABASE_URL.replace('15433', '5432'),
    dockerLocal.NTC_CMS_POC_DATABASE_URL.replace('127.0.0.1', 'example.invalid'),
    dockerLocal.NTC_CMS_POC_DATABASE_URL.replace('b'.repeat(64), 'short'),
  ]) {
    assert.throws(() => readProbeEnvironment({ ...dockerLocal, NTC_CMS_POC_DATABASE_URL: url }));
  }
  assert.throws(() =>
    readProbeEnvironment({
      ...enabled,
      NTC_CMS_POC_DATABASE_URL: dockerLocal.NTC_CMS_POC_DATABASE_URL,
    }),
  );
});

test('persistência Docker local rejeita flags CI, runner, Vercel e rótulo ambíguo', () => {
  for (const changes of [
    { CI: 'true' },
    { GITHUB_ACTIONS: 'true' },
    { RUNNER_ENVIRONMENT: 'self-hosted' },
    { RUNNER_OS: 'Linux' },
    { GITHUB_SHA: 'a'.repeat(40) },
    { GITHUB_RUN_ID: '1' },
    { GITHUB_RUN_ATTEMPT: '1' },
    { RUNNER_TEMP: '/tmp' },
    { NTC_CMS_PERSISTENCE_CI: '1' },
    { NTC_CMS_NATIVE_NEXT_CI: '1' },
    { NTC_CMS_MODEL_CI: '1' },
    { VERCEL: '1' },
    { NTC_CMS_PERSISTENCE_LOCAL: '0' },
    { NTC_CMS_POC: '0' },
    { NTC_CMS_PERSISTENCE_LABEL: 'ci-' + 'a'.repeat(32) },
  ]) {
    const env = { ...dockerLocal, ...changes };
    assert.equal(isPersistenceFixtureAllowed(env), false);
    assert.throws(() => readProbeEnvironment(env));
  }
});
