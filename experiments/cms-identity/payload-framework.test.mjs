import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { before, test } from 'node:test';
import { postgresAdapter } from '@payloadcms/db-postgres';
import {
  BasePayload,
  buildConfig,
  executeAccess,
  executeAuthStrategies,
  forgotPasswordOperation,
  loginOperation,
  registerFirstUserOperation,
  resetPasswordOperation,
  unlockOperation,
  verifyEmailOperation,
} from 'payload';
import { createClosedPayloadBoundary } from './payload-closed-boundary.mjs';
import { readFactor } from './native-totp-enrollment.mts';
import { dispatchPrivateUpload, privateUploadPath } from './native-next/native-media-upload.mts';
import './native-identity-boundary.test.mjs';
import './native-session-cookie.test.mjs';
import './native-mfa-binding-boundary.test.mjs';
import './native-totp-envelope.test.mjs';
import './native-totp.test.mjs';
import './native-recovery.test.mjs';
import './native-security.test.mjs';
import './content-model.test.mjs';
import './native-next/native-next-environment.test.mjs';

let payload;
let config;
let collection;

const forbidden = (error) => error?.name === 'Forbidden' && error?.status === 403;
const noDatabase = () => {
  throw new Error('Conexão ou operação de banco não permitida neste teste.');
};

test('leitura de fator preserva bigint, campos nulos e recusa resultados incompatíveis', async () => {
  const factor = {
    factor_id: '9cdd18c5-1c10-4453-ac5e-7ed082ff8840',
    envelope: 'fixture-envelope',
    state: 'active',
    enrollment_sid: null,
    pending_valid: null,
    locked: null,
    locked_until: null,
    epoch: '42',
    last_step: '0',
    attempts: 0,
  };
  const client = (rows, rowCount = rows.length) => ({
    query: async (sql, values) => {
      assert.match(sql, /FOR UPDATE/);
      assert.deepEqual(values, [1]);
      return { rows, rowCount };
    },
  });
  assert.equal(await readFactor(client([]), 1), undefined);
  assert.deepEqual(await readFactor(client([factor]), 1), factor);
  for (const result of [
    client([factor], 0),
    client([factor, factor]),
    client([{ ...factor, attempts: '0' }]),
    client([{ ...factor, last_step: '9007199254740992' }]),
    client([{ ...factor, locked: 'false' }]),
  ]) {
    await assert.rejects(readFactor(result, 1), { message: 'Fator TOTP persistido incompatível.' });
  }
});

test('upload privado recusa transporte inválido antes de inicializar o Payload', async () => {
  const originalFlag = process.env.NTC_CMS_INTEGRATED_FIXTURE;
  const options = { config: { then: noDatabase }, cacheKey: 'upload-no-database', mfaContext: {} };
  const headers = {
    'content-type': 'application/octet-stream',
    'content-length': '1',
    'x-ntc-media-title': 'Teste',
    'x-ntc-media-alt': 'Imagem',
  };
  const request = (overrides = {}) =>
    new Request('http://127.0.0.1:3201' + privateUploadPath, {
      method: 'POST',
      headers: { ...headers, ...overrides },
    });
  try {
    delete process.env.NTC_CMS_INTEGRATED_FIXTURE;
    assert.equal((await dispatchPrivateUpload(request(), options)).status, 404);
    process.env.NTC_CMS_INTEGRATED_FIXTURE = '1';
    for (const [overrides, status, error] of [
      [{ 'content-type': 'application/json' }, 415, 'unsupported_media_type'],
      [{ 'content-encoding': 'gzip' }, 415, 'unsupported_media_type'],
      [{ 'content-length': '5242881' }, 413, 'too_large'],
      [{ 'content-length': '0' }, 413, 'too_large'],
      [{ 'x-ntc-media-alt': '%00' }, 400, 'invalid_media'],
    ]) {
      const response = await dispatchPrivateUpload(request(overrides), options);
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), { error });
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
  } finally {
    if (originalFlag === undefined) delete process.env.NTC_CMS_INTEGRATED_FIXTURE;
    else process.env.NTC_CMS_INTEGRATED_FIXTURE = originalFlag;
  }
});

before(async () => {
  // Adaptador real, com inicialização de esquema somente em memória.
  // O destino não é um banco existente e o driver não permite abrir conexões.
  const adapter = postgresAdapter({
    pool: {
      host: '127.0.0.1',
      port: 1,
      database: 'ntc_framework_no_database',
      user: 'ntc_framework_no_login',
      connectionTimeoutMillis: 1000,
    },
    pg: { Pool: noDatabase, Client: noDatabase },
    push: false,
    disableCreateDatabase: true,
  });
  const init = adapter.init;
  adapter.init = (args) => {
    const db = init(args);
    db.connect = noDatabase;
    return db;
  };

  config = await buildConfig({
    ...createClosedPayloadBoundary(),
    db: adapter,
    secret: randomBytes(32).toString('hex'),
    telemetry: false,
    typescript: { autoGenerate: false },
  });
  payload = await new BasePayload().init({
    config,
    disableDBConnect: true,
    disableOnInit: true,
    cron: false,
  });
  collection = payload.collections['identity-projections'];
  assert.ok(collection);
});

test('Payload inicializado sem conexão, painel e GraphQL desabilitados', () => {
  assert.equal(payload.db.pool, undefined);
  assert.equal(config.admin.disable, true);
  assert.equal(config.admin.user, 'identity-projections');
  assert.equal(config.graphQL.disable, true);
  assert.equal(config.telemetry, false);
  assert.equal(config.jobs.enabled, false);
});

test('somente projeção é coleção de autenticação, sem usuário nativo adicional', () => {
  assert.deepEqual(
    config.collections.filter((item) => item.auth).map((item) => item.slug),
    ['identity-projections'],
  );
  assert.equal(collection.config.admin.useAsTitle, 'identityId');
  assert.equal(collection.config.auth.disableLocalStrategy, true);
  assert.equal(collection.config.auth.useAPIKey, false);
  assert.equal(collection.config.auth.useSessions, false);
});

test('nenhum campo de credencial ou papel duplicado é introduzido na projeção', () => {
  const fields = collection.config.flattenedFields.map((field) => field.name);
  assert.ok(fields.includes('identityId'));
  for (const name of [
    'email',
    'username',
    'password',
    'salt',
    'hash',
    'resetPasswordToken',
    'resetPasswordExpiration',
    'sessions',
    'apiKey',
    'enableAPIKey',
    'role',
    'status',
  ]) {
    assert.equal(fields.includes(name), false, name);
  }
});

test('endpoints da projeção desabilitados; endpoint global continua presente', () => {
  assert.equal(collection.config.endpoints, false);
  assert.ok(config.endpoints.some((endpoint) => endpoint.path === '/access'));
});

test('registro real de estratégias não contém JWT local nem API key', () => {
  assert.deepEqual(
    payload.authStrategies.map((strategy) => strategy.name),
    ['ntc-identity-closed'],
  );
});

for (const [name, headers] of [
  ['anônimo', {}],
  ['Bearer sintético', { authorization: 'Bearer invalid-fixture' }],
  ['JWT sintético', { authorization: 'JWT invalid-fixture' }],
  ['API key sintética', { authorization: 'identity-projections API-Key invalid-fixture' }],
  ['cookie sintético', { cookie: 'payload-token=invalid-fixture' }],
  ['headers de papel forjados', { 'x-role': 'administrator', 'x-assurance': 'mfa' }],
]) {
  test('execução real das estratégias nega ' + name, async () => {
    const result = await executeAuthStrategies({
      payload,
      headers: new Headers(headers),
      canSetHeaders: false,
    });
    assert.equal(result.user, null);
  });
}

const forgedUser = {
  id: 1,
  collection: 'identity-projections',
  role: 'administrator',
  assurance: 'mfa',
  status: 'active',
};

for (const action of ['admin', 'create', 'read', 'update', 'delete', 'unlock', 'readVersions']) {
  test('executeAccess do Payload nega ' + action + ' mesmo com ator forjado', async () => {
    const req = { payload, user: forgedUser, context: { verified: true } };
    await assert.rejects(
      executeAccess({ req, collectionConfig: collection.config }, collection.config.access[action]),
      forbidden,
    );
    assert.equal(
      await executeAccess(
        { req, collectionConfig: collection.config, disableErrors: true },
        collection.config.access[action],
      ),
      false,
    );
  });
}

test('acesso ao campo identityId continua negado após sanitização', async () => {
  const field = collection.config.fields.find((item) => item.name === 'identityId');
  assert.ok(field);
  assert.equal(field.unique, true);
  for (const action of ['create', 'read', 'update']) {
    assert.equal(await field.access[action]({ req: { payload, user: forgedUser } }), false);
  }
});

for (const [name, operation] of [
  ['login', loginOperation],
  ['primeiro usuário', registerFirstUserOperation],
  ['esqueci a senha', forgotPasswordOperation],
  ['redefinição de senha', resetPasswordOperation],
  ['desbloqueio', unlockOperation],
  ['verificação de e-mail', verifyEmailOperation],
]) {
  test('operação nativa real bloqueada: ' + name, async () => {
    await assert.rejects(
      operation({
        collection,
        req: { payload, user: null },
        data: {
          email: 'fixture@ntc.example',
          password: 'synthetic-fixture',
          token: 'invalid-fixture',
        },
        token: 'invalid-fixture',
        overrideAccess: true,
        disableEmail: true,
      }),
      forbidden,
    );
  });
}

test('adaptador permanece desconectado ao final dos testes', () => {
  assert.equal(payload.db.pool, undefined);
  assert.equal(payload.db.drizzle, undefined);
});

// Exercise the real entry points in fresh processes, without a database.
// An authorized environment must reach the input guard, never a SQL operation.
test('primitivas internas compartilham autorização local e CI sem abrir banco', () => {
  const local = {
    NTC_CMS_POC: '1',
    NTC_CMS_PERSISTENCE_LOCAL: '1',
    NTC_CMS_PERSISTENCE_LABEL: 'local-' + 'a'.repeat(32),
    NTC_CMS_POC_DATABASE_URL:
      'postgresql://ntc_cms_poc:' + 'b'.repeat(64) + '@127.0.0.1:15433/ntc_cms_poc',
  };
  const hosted = {
    NTC_CMS_POC: '1',
    CI: 'true',
    GITHUB_ACTIONS: 'true',
    RUNNER_ENVIRONMENT: 'github-hosted',
    RUNNER_OS: 'Linux',
    NTC_CMS_PERSISTENCE_CI: '1',
    NTC_CMS_PERSISTENCE_LABEL: 'ci-' + 'a'.repeat(32),
    NTC_CMS_POC_DATABASE_URL: local.NTC_CMS_POC_DATABASE_URL.replace('15433', '5432'),
  };
  const program = `
    import assert from 'node:assert/strict';
    import { bootstrapNativeAdministrator } from './native-bootstrap.mts';
    import { changeNativeAccount, AccountChangeDenied } from './native-account-transactions.mts';
    import { inspectNativeSession, loginNativeSession } from './native-session-transactions.mts';
    const noDatabase = () => { throw new Error('DB_ACCESS_FORBIDDEN'); };
    const payload = {
      db: {
        poolOptions: { connectionString: process.env.NTC_CMS_POC_DATABASE_URL, max: 4 },
        pool: { connect: noDatabase, query: noDatabase },
        beginTransaction: noDatabase,
      },
      collections: { users: { config: { endpoints: false, auth: { verify: true, useSessions: true } } } },
      config: { admin: { disable: true }, graphQL: { disable: true } },
    };
    if (process.argv[1] === 'allow') {
      await assert.rejects(bootstrapNativeAdministrator(payload, null), { message: 'Credencial sintética inválida.' });
      const credentials = { email: 'bootstrap-probe@example.invalid', password: 'a'.repeat(64) };
      for (const input of [credentials.email, { ...credentials, role: 'author' }, { ...credentials, password: 1 }]) {
        await assert.rejects(bootstrapNativeAdministrator(payload, input), { message: 'Credencial sintética inválida.' });
      }
      let rolledBack;
      const invalidAdapter = {
        ...payload,
        create: noDatabase,
        db: {
          ...payload.db,
          beginTransaction: async () => 'fixture-tx',
          sessions: { 'fixture-tx': { db: { execute: noDatabase } } },
          execute: async () => ({ rows: [] }),
          rollbackTransaction: async (id) => { rolledBack = id; },
        },
      };
      await assert.rejects(bootstrapNativeAdministrator(invalidAdapter, credentials), {
        message: 'Resultado PostgreSQL incompatível.',
      });
      assert.equal(rolledBack, 'fixture-tx');
      await assert.rejects(changeNativeAccount(payload, null), AccountChangeDenied);
      const change = { actorId: 1, targetId: 2, field: 'role', value: 'author' };
      for (const revokedSessions of [0, null]) {
        const results = [
          { rows: [], rowCount: null },
          { rows: [], rowCount: null },
          { rows: [], rowCount: null },
          { rows: [{ allowed: true }], rowCount: 1 },
          { rows: [{ consumed: true }], rowCount: 1 },
          { rows: [
            { id: 1, role: 'administrator', status: 'active', _verified: true },
            { id: 2, role: 'editor', status: 'active', _verified: null },
          ], rowCount: 2 },
          { rows: [], rowCount: 1 },
          { rows: [], rowCount: revokedSessions },
        ];
        const terminal = [];
        const accountClient = {
          query: async (sql) => {
            if (sql === 'COMMIT' || sql === 'ROLLBACK') {
              terminal.push(sql);
              return { rows: [], rowCount: null };
            }
            const result = results.shift();
            assert.ok(result);
            return result;
          },
          release: (discard) => terminal.push(discard),
        };
        const fixture = { ...payload, db: { ...payload.db, pool: { connect: async () => accountClient } } };
        if (revokedSessions === null) {
          await assert.rejects(changeNativeAccount(fixture, change, true), {
            message: 'Revogação de sessões não confirmada.',
          });
          assert.deepEqual(terminal, ['ROLLBACK', false]);
        } else {
          assert.deepEqual(await changeNativeAccount(fixture, change), { changed: true, revokedSessions });
          assert.deepEqual(terminal, ['COMMIT', false]);
        }
        assert.equal(results.length, 0);
      }
      assert.equal(await inspectNativeSession(payload, 'invalid'), null);
      rolledBack = undefined;
      await assert.rejects(loginNativeSession(invalidAdapter, credentials), {
        message: 'Resultado PostgreSQL incompatível.',
      });
      assert.equal(rolledBack, 'fixture-tx');
    } else {
      const denied = (error) => /não autorizad[ao]/.test(error.message);
      await assert.rejects(bootstrapNativeAdministrator(payload, null), denied);
      await assert.rejects(changeNativeAccount(payload, null), denied);
      await assert.rejects(inspectNativeSession(payload, 'invalid'), denied);
    }
  `;
  for (const [label, mode, environment] of [
    ['local', 'allow', local],
    ['hospedado', 'allow', hosted],
    ['local com CI', 'deny', { ...local, CI: 'true' }],
    ['local com Vercel', 'deny', { ...local, VERCEL: '1' }],
    ['self-hosted', 'deny', { ...hosted, RUNNER_ENVIRONMENT: 'self-hosted' }],
    ['hospedado com flag local', 'deny', { ...hosted, NTC_CMS_PERSISTENCE_LOCAL: '1' }],
    [
      'PoC manual sem autorização de fixture',
      'deny',
      {
        NTC_CMS_POC: '1',
        NTC_CMS_POC_DATABASE_URL: hosted.NTC_CMS_POC_DATABASE_URL,
      },
    ],
  ]) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', program, mode], {
      cwd: import.meta.dirname,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, ...environment },
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(result.status, 0, 'Falha na fronteira interna: ' + label);
  }
});
