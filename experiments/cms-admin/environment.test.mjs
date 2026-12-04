import assert from 'node:assert/strict';
import test from 'node:test';
import { adminOrigin, isLocalAdminRequest, readAdminEnvironment } from './environment.mjs';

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
