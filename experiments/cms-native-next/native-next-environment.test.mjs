import assert from 'node:assert/strict';
import test from 'node:test';
import {
  nativeNextOrigin,
  readNativeNextEnvironment,
  readNativeNextMfaContext,
} from './native-next-environment.mts';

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

const localDocker = {
  NTC_CMS_PERSISTENCE_LOCAL: '1',
  NTC_CMS_NATIVE_NEXT_LOCAL: '1',
  NTC_CMS_PERSISTENCE_LABEL: 'local-' + 'a'.repeat(32),
  NTC_CMS_NATIVE_NEXT_SECRET: 'b'.repeat(64),
  NTC_CMS_POC: '1',
  NTC_CMS_POC_DATABASE_URL: `postgresql://ntc_cms_poc:${'c'.repeat(64)}@127.0.0.1:15433/ntc_cms_poc`,
};

test('Next nativo local exige autorização própria e porta de persistência dedicada', () => {
  const result = readNativeNextEnvironment(localDocker);
  assert.equal(result.origin, nativeNextOrigin);
  assert.equal(result.connectionString, localDocker.NTC_CMS_POC_DATABASE_URL);
  for (const changes of [
    { NTC_CMS_NATIVE_NEXT_LOCAL: '0' },
    { NTC_CMS_NATIVE_NEXT_CI: '1' },
    { NTC_CMS_PERSISTENCE_LOCAL: '0' },
    { CI: 'true' },
    { GITHUB_ACTIONS: 'true' },
    { VERCEL: '1' },
    { NTC_CMS_NATIVE_NEXT_SECRET: 'invalid' },
    { NTC_CMS_POC_DATABASE_URL: allowed.NTC_CMS_POC_DATABASE_URL },
  ]) {
    assert.throws(() => readNativeNextEnvironment({ ...localDocker, ...changes }));
  }
  assert.throws(() => readNativeNextEnvironment({ ...allowed, NTC_CMS_NATIVE_NEXT_LOCAL: '1' }));
});

const mfaEnvironment = {
  NTC_CMS_NATIVE_MFA_KEY: 'd'.repeat(64),
  NTC_CMS_NATIVE_ADMISSION_KEY: 'e'.repeat(64),
  NTC_CMS_NATIVE_MFA_SCOPE: 'f180de76-ef54-4c55-886d-3c458b9f39a4',
};

test('contexto MFA usa chaves independentes nas fixtures de CI e Docker', () => {
  for (const environment of [allowed, localDocker]) {
    const result = readNativeNextMfaContext({ ...environment, ...mfaEnvironment });
    assert.equal(result.keyId, 'next-mfa-ci');
    assert.equal(result.scope, mfaEnvironment.NTC_CMS_NATIVE_MFA_SCOPE);
    assert.deepEqual(
      result.key.export(),
      Buffer.from(mfaEnvironment.NTC_CMS_NATIVE_MFA_KEY, 'hex'),
    );
    assert.deepEqual(
      result.admissionKey.export(),
      Buffer.from(mfaEnvironment.NTC_CMS_NATIVE_ADMISSION_KEY, 'hex'),
    );
  }
});

test('contexto MFA rejeita valores ausentes, chaves repetidas e escopo inválido', () => {
  for (const changes of [
    { NTC_CMS_NATIVE_MFA_KEY: undefined },
    { NTC_CMS_NATIVE_ADMISSION_KEY: undefined },
    { NTC_CMS_NATIVE_MFA_KEY: mfaEnvironment.NTC_CMS_NATIVE_ADMISSION_KEY },
    { NTC_CMS_NATIVE_MFA_KEY: allowed.NTC_CMS_NATIVE_NEXT_SECRET },
    { NTC_CMS_NATIVE_ADMISSION_KEY: allowed.NTC_CMS_NATIVE_NEXT_SECRET },
    { NTC_CMS_NATIVE_MFA_SCOPE: 'f180de76-ef54-1c55-886d-3c458b9f39a4' },
  ]) {
    assert.throws(() => readNativeNextMfaContext({ ...allowed, ...mfaEnvironment, ...changes }), {
      message: 'Contexto MFA Next indisponível.',
    });
  }
});

test('contexto MFA exige uma fixture autorizada mesmo com chaves válidas', () => {
  assert.throws(
    () => readNativeNextMfaContext({ ...allowed, ...mfaEnvironment, NTC_CMS_NATIVE_NEXT_CI: '0' }),
    { message: 'Integração Next nativa exclusiva do CI descartável.' },
  );
});
