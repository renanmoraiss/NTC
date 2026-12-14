import assert from 'node:assert/strict';
import { test } from 'node:test';
import { concurrencyTransport } from './concurrency-transport.mjs';

const id = 'a'.repeat(64);
const password = 'b'.repeat(64);
const ci = {
  CI: 'true',
  GITHUB_ACTIONS: 'true',
  RUNNER_ENVIRONMENT: 'github-hosted',
  RUNNER_OS: 'Linux',
  NTC_POSTGRES_CI: '1',
  PGPASSWORD: password,
};

test('preserva o psql local e remove variáveis PG herdadas', () => {
  const local = concurrencyTransport(
    ['--local-poc', 'C:/PostgreSQL/psql.exe'],
    { PGPASSWORD: password, PGHOST: 'outro-host', PATH: 'local' },
    'win32',
  );
  assert.deepEqual(local, {
    command: 'C:/PostgreSQL/psql.exe',
    prefix: [],
    env: { PATH: 'local' },
  });
});

test('modo local não funciona no CI nem em GitHub Actions', () => {
  for (const environment of [ci, { PGPASSWORD: password, GITHUB_ACTIONS: 'true' }]) {
    assert.throws(() => concurrencyTransport(['--local-poc', 'psql'], environment, 'linux'));
  }
});

test('CI usa apenas Docker local e psql dentro do contêiner indicado', () => {
  const result = concurrencyTransport(
    ['--ci-poc', id],
    { ...ci, DOCKER_HOST: 'tcp://example.invalid:2375', PGHOST: 'example.invalid' },
    'linux',
  );
  assert.equal(result.command, '/usr/bin/docker');
  assert.deepEqual(result.prefix, [
    '--host',
    'unix:///var/run/docker.sock',
    'exec',
    '-i',
    '--user',
    'postgres',
    '--env',
    'PGPASSWORD',
    '--env',
    'PGAPPNAME',
    '--env',
    'PGCONNECT_TIMEOUT',
    '--env',
    'PGCLIENTENCODING',
    id,
    'psql',
  ]);
  assert.deepEqual(result.env, { LANG: 'C.UTF-8' });
  assert.ok(!result.prefix.includes(password));
});

test('CI rejeita cada autorização ausente ou incorreta', () => {
  for (const key of Object.keys(ci)) {
    assert.throws(() => concurrencyTransport(['--ci-poc', id], { ...ci, [key]: '' }, 'linux'));
  }
  assert.throws(() =>
    concurrencyTransport(['--ci-poc', id], { ...ci, RUNNER_ENVIRONMENT: 'self-hosted' }, 'linux'),
  );
  assert.throws(() => concurrencyTransport(['--ci-poc', id], ci, 'win32'));
});

test('rejeita destino, credencial, argumentos e ambientes inesperados', () => {
  for (const args of [
    [],
    ['--ci-poc'],
    ['--ci-poc', 'postgres'],
    ['--ci-poc', '--privileged'],
    ['--ci-poc', id, 'extra'],
    ['--local', 'psql'],
  ]) {
    assert.throws(() => concurrencyTransport(args, ci, 'linux'));
  }
  assert.throws(() =>
    concurrencyTransport(['--ci-poc', id], { ...ci, PGPASSWORD: 'short' }, 'linux'),
  );
  assert.throws(() => concurrencyTransport(['--ci-poc', id], { ...ci, VERCEL: '1' }, 'linux'));
});

test('Docker local exige autorização própria e mantém transporte isolado', () => {
  const local = { NTC_POSTGRES_LOCAL: '1', PGPASSWORD: password };
  const args = ['--local-docker-poc', id];
  assert.deepEqual(
    concurrencyTransport(
      args,
      { ...local, DOCKER_HOST: 'tcp://example.invalid', PGHOST: 'remote' },
      'linux',
    ),
    concurrencyTransport(['--ci-poc', id], ci, 'linux'),
  );
  for (const key of [
    'CI',
    'GITHUB_ACTIONS',
    'RUNNER_ENVIRONMENT',
    'RUNNER_OS',
    'NTC_POSTGRES_CI',
    'VERCEL',
  ]) {
    assert.throws(() => concurrencyTransport(args, { ...local, [key]: '1' }, 'linux'));
  }
  assert.throws(() => concurrencyTransport(args, { PGPASSWORD: password }, 'linux'));
  assert.throws(() => concurrencyTransport(args, { ...local, PGPASSWORD: 'short' }, 'linux'));
  assert.throws(() => concurrencyTransport(args, local, 'win32'));
  assert.throws(() => concurrencyTransport(['--local-docker-poc', 'postgres'], local, 'linux'));
  assert.throws(() => concurrencyTransport(['--ci-poc', id], local, 'linux'));
  assert.throws(() =>
    concurrencyTransport(['--ci-poc', id], { ...ci, NTC_POSTGRES_LOCAL: '1' }, 'linux'),
  );
});
