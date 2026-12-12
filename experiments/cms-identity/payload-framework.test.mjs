import assert from 'node:assert/strict';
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
