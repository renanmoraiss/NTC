import assert from 'node:assert/strict';
import test from 'node:test';
import { hasHttpOnlyAttribute } from './cookie-attributes.mjs';
import {
  adminOrigin,
  isAdminFixtureEnvironmentAllowed,
  isLocalAdminRequest,
  readAdminEnvironment,
} from './environment.mjs';

const valid = {
  NTC_CMS_ADMIN_POC: '1',
  NTC_CMS_ADMIN_DATABASE_URL:
    'postgresql://ntc_cms_admin_poc:example@127.0.0.1:5432/ntc_cms_admin_poc',
  NTC_CMS_ADMIN_SECRET: 'a'.repeat(64),
};

test('aceita somente a configuração administrativa isolada', () => {
  assert.equal(readAdminEnvironment(valid).connectionString, valid.NTC_CMS_ADMIN_DATABASE_URL);
  assert.equal(readAdminEnvironment(valid).secret, valid.NTC_CMS_ADMIN_SECRET);
});

for (const [name, changes] of [
  ['sem autorização', { NTC_CMS_ADMIN_POC: '0' }],
  ['em CI', { CI: 'true' }],
  ['na Vercel', { VERCEL: '1' }],
  ['sem segredo', { NTC_CMS_ADMIN_SECRET: '' }],
  ['segredo inválido', { NTC_CMS_ADMIN_SECRET: 'abc' }],
  ['URL ausente', { NTC_CMS_ADMIN_DATABASE_URL: undefined }],
  [
    'URL remota',
    {
      NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL.replace(
        '127.0.0.1',
        'example.com',
      ),
    },
  ],
  [
    'porta incorreta',
    { NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL.replace('5432', '5433') },
  ],
  [
    'banco da fase 02A',
    {
      NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL.replaceAll(
        'ntc_cms_admin_poc',
        'ntc_cms_poc',
      ),
    },
  ],
  [
    'usuário privilegiado',
    {
      NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL.replace(
        'ntc_cms_admin_poc:',
        'postgres:',
      ),
    },
  ],
  [
    'sem senha',
    { NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL.replace(':example@', '@') },
  ],
  [
    'parâmetros extras',
    { NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL + '?sslmode=disable' },
  ],
  ['fragmento', { NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL + '#x' }],
]) {
  test('nega ambiente ' + name, () => {
    assert.throws(
      () => readAdminEnvironment({ ...valid, ...changes }),
      (error) => {
        assert.ok(!error.message.includes('example@'));
        assert.ok(!error.message.includes(valid.NTC_CMS_ADMIN_SECRET));
        return true;
      },
    );
  });
}

function request(method, extra = {}, env = valid) {
  return isLocalAdminRequest(method, new Headers({ host: '127.0.0.1:3200', ...extra }), env);
}

test('permite leitura local e mutação de mesma origem', () => {
  assert.equal(request('GET'), true);
  assert.equal(request('POST', { origin: adminOrigin }), true);
});

for (const [name, method, headers, env] of [
  ['host externo', 'GET', { host: 'example.com' }],
  ['host localhost não autorizado', 'GET', { host: 'localhost:3200' }],
  ['host encaminhado externo', 'GET', { 'x-forwarded-host': 'example.com' }],
  ['origem externa', 'POST', { origin: 'https://example.com' }],
  ['origem de outra porta', 'POST', { origin: 'http://127.0.0.1:3000' }],
  ['origem nula', 'POST', { origin: 'null' }],
  ['mutação sem origem', 'DELETE', {}],
  ['navegação cross-site', 'GET', { 'sec-fetch-site': 'cross-site' }],
  ['flag ausente', 'GET', {}, {}],
  ['CI', 'GET', {}, { ...valid, CI: 'true' }],
]) {
  test('nega requisição: ' + name, () => {
    assert.equal(request(method, headers, env), false);
  });
}

const hosted = {
  ...valid,
  CI: 'true',
  GITHUB_ACTIONS: 'true',
  RUNNER_ENVIRONMENT: 'github-hosted',
  RUNNER_OS: 'Linux',
  NTC_CMS_ADMIN_HTTP_CI: '1',
};

test('autoriza somente o modo CI hospedado explicitamente habilitado', () => {
  assert.equal(readAdminEnvironment(hosted).secret, valid.NTC_CMS_ADMIN_SECRET);
  assert.equal(request('GET', {}, hosted), true);
  assert.equal(request('POST', { origin: adminOrigin }, hosted), true);
  assert.equal(request('POST', {}, hosted), false);
  assert.equal(request('GET', { host: 'example.com' }, hosted), false);
});

test('modo CI parcial, self-hosted, Vercel ou sem flag permanece fechado', () => {
  for (const changes of [
    { CI: undefined },
    { GITHUB_ACTIONS: undefined },
    { RUNNER_ENVIRONMENT: 'self-hosted' },
    { RUNNER_OS: 'Windows' },
    { NTC_CMS_ADMIN_HTTP_CI: '0' },
    { VERCEL: '1' },
    { NTC_CMS_ADMIN_POC: '0' },
  ]) {
    const environment = { ...hosted, ...changes };
    assert.throws(() => readAdminEnvironment(environment));
    assert.equal(request('GET', {}, environment), false);
  }
  assert.throws(() => readAdminEnvironment({ ...valid, NTC_CMS_ADMIN_HTTP_CI: '1' }));
});

test('modo CI não relaxa a validação de URL e segredo', () => {
  for (const changes of [
    { NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL + '?sslmode=disable' },
    { NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL.replace('5432', '5433') },
    { NTC_CMS_ADMIN_SECRET: 'invalid' },
  ]) {
    assert.throws(() => readAdminEnvironment({ ...hosted, ...changes }));
  }
});

test('reconhece HttpOnly padrão e serialização do Payload 3.94.2', () => {
  for (const value of ['HttpOnly', 'HttpOnly=true', 'httponly=TRUE']) {
    assert.equal(hasHttpOnlyAttribute('payload-token=fixture; Path=/; ' + value), true);
  }
});

test('não confunde valores, nomes ou atributos inválidos com HttpOnly', () => {
  for (const value of [
    undefined,
    '',
    'payload-token=HttpOnly',
    'payload-token=fixture; Path=/HttpOnly',
    'payload-token=fixture; NotHttpOnly',
    'payload-token=fixture; HttpOnly=false',
    'payload-token=fixture; HttpOnly=',
    'payload-token=fixture; HttpOnlyExtra=true',
  ]) {
    assert.equal(hasHttpOnlyAttribute(value), false);
  }
});

const localDocker = {
  ...valid,
  NTC_CMS_ADMIN_HTTP_LOCAL: '1',
  NTC_CMS_ADMIN_DATABASE_URL: `postgresql://ntc_cms_admin_poc:${'b'.repeat(64)}@127.0.0.1:15432/ntc_cms_admin_poc`,
};

test('fixture Docker local usa somente porta dedicada e credencial descartável', () => {
  assert.equal(isAdminFixtureEnvironmentAllowed(localDocker), true);
  assert.equal(
    readAdminEnvironment(localDocker).connectionString,
    localDocker.NTC_CMS_ADMIN_DATABASE_URL,
  );
  assert.equal(request('GET', {}, localDocker), true);
  assert.equal(request('POST', {}, localDocker), false);
  assert.equal(request('GET', { host: 'example.com' }, localDocker), false);
  assert.equal(isAdminFixtureEnvironmentAllowed(valid), false);
  assert.equal(isAdminFixtureEnvironmentAllowed(hosted), true);
  assert.throws(() =>
    readAdminEnvironment({
      ...localDocker,
      NTC_CMS_ADMIN_DATABASE_URL: valid.NTC_CMS_ADMIN_DATABASE_URL,
    }),
  );
  assert.throws(() =>
    readAdminEnvironment({
      ...localDocker,
      NTC_CMS_ADMIN_DATABASE_URL: localDocker.NTC_CMS_ADMIN_DATABASE_URL.replace(
        '127.0.0.1',
        'example.invalid',
      ),
    }),
  );
  assert.throws(() =>
    readAdminEnvironment({
      ...valid,
      NTC_CMS_ADMIN_DATABASE_URL: localDocker.NTC_CMS_ADMIN_DATABASE_URL,
    }),
  );
});

test('fixture Docker local rejeita CI, metadados de runner e flags ambíguas', () => {
  for (const changes of [
    { CI: 'true' },
    { GITHUB_ACTIONS: 'true' },
    { RUNNER_ENVIRONMENT: 'self-hosted' },
    { RUNNER_OS: 'Linux' },
    { GITHUB_SHA: 'a'.repeat(40) },
    { GITHUB_RUN_ID: '1' },
    { GITHUB_RUN_ATTEMPT: '1' },
    { RUNNER_TEMP: '/tmp' },
    { NTC_CMS_ADMIN_HTTP_CI: '1' },
    { NTC_CMS_ADMIN_HTTP_LOCAL: '0' },
    { NTC_CMS_ADMIN_POC: '0' },
    { VERCEL: '1' },
  ]) {
    const env = { ...localDocker, ...changes };
    assert.equal(isAdminFixtureEnvironmentAllowed(env), false);
    assert.throws(() => readAdminEnvironment(env));
    assert.equal(request('GET', {}, env), false);
  }
});
