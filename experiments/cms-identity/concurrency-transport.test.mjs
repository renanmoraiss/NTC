import assert from 'node:assert/strict';
import { test } from 'node:test';
import { concurrencyTransport } from './concurrency-transport.mts';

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

test('modo local remove variáveis PG sem distinguir caixa e não altera ambiente original', () => {
  const env = Object.freeze({ PGPASSWORD: password, pgHost: 'remote', PgPort: '5432', PGSSLMODE: 'require', PATH: 'local', LANG: 'C.UTF-8' });
  const args = Object.freeze(['--local-poc', 'psql']);
  assert.deepEqual(concurrencyTransport(args, env, 'linux'), { command: 'psql', prefix: [], env: { PATH: 'local', LANG: 'C.UTF-8' } });
  assert.equal(env.PGPASSWORD, password);
  assert.equal(env.pgHost, 'remote');
});

test('transporte Docker não herda ambiente nem inclui credencial em argumentos', () => {
  const local = { NTC_POSTGRES_LOCAL: '1', PGPASSWORD: password };
  const inherited = { DOCKER_HOST: 'tcp://remote.invalid:2375', DOCKER_CONTEXT: 'remote', PGHOST: 'remote', PATH: 'other', HOME: '/tmp/fixture', GITHUB_TOKEN: 'synthetic-fixture' };
  for (const [flag, env] of [['--ci-poc', ci], ['--local-docker-poc', local]]) {
    const transport = concurrencyTransport([flag, id], { ...env, ...inherited }, 'linux');
    assert.deepEqual(transport.env, { LANG: 'C.UTF-8' });
    assert.equal(transport.prefix.includes(password), false);
    assert.equal(transport.prefix.includes('synthetic-fixture'), false);
    assert.deepEqual(transport.prefix.slice(0, 3), ['--host', 'unix:///var/run/docker.sock', 'exec']);
  }
});
