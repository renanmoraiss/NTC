import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeNextOrigin, readNativeNextEnvironment, readNativeNextMfaContext } from './native-next-environment.mts';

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

const mfa = {
  NTC_CMS_NATIVE_MFA_KEY: 'd'.repeat(64),
  NTC_CMS_NATIVE_ADMISSION_KEY: 'e'.repeat(64),
  NTC_CMS_NATIVE_MFA_SCOPE: '01234567-89ab-4cde-8fab-0123456789ab',
};

test('contexto MFA cria duas chaves independentes de 32 bytes em CI e Docker local', () => {
  for (const fixture of [allowed, localDocker]) {
    const context = readNativeNextMfaContext({ ...fixture, ...mfa });
    assert.equal(context.key.type, 'secret');
    assert.equal(context.admissionKey.type, 'secret');
    assert.equal(context.key.symmetricKeySize, 32);
    assert.equal(context.admissionKey.symmetricKeySize, 32);
    assert.deepEqual(context.key.export(), Buffer.from(mfa.NTC_CMS_NATIVE_MFA_KEY, 'hex'));
    assert.deepEqual(context.admissionKey.export(), Buffer.from(mfa.NTC_CMS_NATIVE_ADMISSION_KEY, 'hex'));
    assert.equal(context.scope, mfa.NTC_CMS_NATIVE_MFA_SCOPE);
    assert.equal(context.keyId, 'next-mfa-ci');
  }
});

test('contexto MFA exige chaves e escopo completos, formato hexadecimal e UUID v4', () => {
  for (const changes of [
    { NTC_CMS_NATIVE_MFA_KEY: undefined },
    { NTC_CMS_NATIVE_ADMISSION_KEY: undefined },
    { NTC_CMS_NATIVE_MFA_SCOPE: undefined },
    { NTC_CMS_NATIVE_MFA_KEY: 'd'.repeat(63) },
    { NTC_CMS_NATIVE_ADMISSION_KEY: 'E'.repeat(64) },
    { NTC_CMS_NATIVE_MFA_SCOPE: '01234567-89ab-1cde-8fab-0123456789ab' },
    { NTC_CMS_NATIVE_MFA_SCOPE: '01234567-89ab-4cde-7fab-0123456789ab' },
  ]) assert.throws(() => readNativeNextMfaContext({ ...allowed, ...mfa, ...changes }), /Contexto MFA Next indisponível/);
});

test('contexto MFA recusa reutilização entre os três segredos', () => {
  for (const changes of [
    { NTC_CMS_NATIVE_MFA_KEY: allowed.NTC_CMS_NATIVE_NEXT_SECRET },
    { NTC_CMS_NATIVE_ADMISSION_KEY: allowed.NTC_CMS_NATIVE_NEXT_SECRET },
    { NTC_CMS_NATIVE_ADMISSION_KEY: mfa.NTC_CMS_NATIVE_MFA_KEY },
  ]) assert.throws(() => readNativeNextMfaContext({ ...allowed, ...mfa, ...changes }), /Contexto MFA Next indisponível/);
});

test('contexto MFA não contorna a autorização do ambiente ou do banco', () => {
  for (const changes of [{ VERCEL: '1' }, { NTC_CMS_NATIVE_NEXT_CI: '0' }, { NTC_CMS_POC_DATABASE_URL: 'postgresql://ntc_cms_poc:synthetic@remote:5432/ntc_cms_poc' }, { NTC_CMS_NATIVE_NEXT_SECRET: undefined }]) {
    assert.throws(() => readNativeNextMfaContext({ ...allowed, ...mfa, ...changes }));
  }
});
