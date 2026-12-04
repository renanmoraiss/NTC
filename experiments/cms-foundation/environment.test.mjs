import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readProbeEnvironment } from './environment.mjs';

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
