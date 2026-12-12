import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { postgresAdapter } from '@payloadcms/db-postgres';
import {
  buildConfig,
  createLocalReq,
  executeAuthStrategies,
  getPayload,
  logoutOperation,
  registerFirstUserOperation,
} from 'payload';
import { describeNativeFailure } from './native-auth-diagnostics.mjs';
import { readProbeEnvironment } from './environment.mjs';
import { createNativeIdentityBoundary, permitsNativeAction } from './native-identity-boundary.mjs';

if (
  process.argv.length !== 2 ||
  process.env.CI !== 'true' ||
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  process.env.RUNNER_OS !== 'Linux' ||
  process.env.NTC_CMS_PERSISTENCE_CI !== '1' ||
  process.env.VERCEL ||
  !/^ci-[a-f0-9]{32}$/.test(process.env.NTC_CMS_PERSISTENCE_LABEL ?? '')
) {
  throw new Error('Autenticação sintética exclusiva do CI hospedado.');
}

const { connectionString } = readProbeEnvironment();
const collection = 'users';
const email = 'native-ci@example.invalid';
const password = randomBytes(32).toString('hex');
const forbidden = (error) => error?.status === 403;
let stage = 'inicialização';
let payload;

async function authenticate(token) {
  return executeAuthStrategies({
    payload,
    headers: new Headers({ Authorization: 'Bearer ' + token }),
    canSetHeaders: false,
  });
}

try {
  payload = await getPayload({
    config: buildConfig({
      ...createNativeIdentityBoundary(),
      secret: randomBytes(32).toString('hex'),
      telemetry: false,
      logger: { options: { level: 'silent' } },
      typescript: { autoGenerate: false },
      db: postgresAdapter({
        pool: { connectionString, max: 2, connectionTimeoutMillis: 5000 },
        push: false,
        disableCreateDatabase: true,
      }),
    }),
  });

  stage = 'contrato de esquema PostgreSQL';
  // Comparar nomes físicos derivados do adaptador fixado com o catálogo real.
  const metadata = await payload.db.pool.query(
    "SELECT table_name, column_name, udt_name, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('users', 'users_sessions')",
  );
  for (const table of ['users', 'users_sessions']) {
    const expected = payload.db.rawTables[table];
    assert.ok(expected);
    for (const column of Object.values(expected.columns)) {
      const actual = metadata.rows.find(
        (row) => row.table_name === table && row.column_name === column.name,
      );
      if (!actual) {
        // Nomes do schema estático, nunca valores de registros.
        console.error('Coluna ausente no esquema de teste: ' + table + '.' + column.name);
        throw new Error('Contrato de esquema incompatível.');
      }
      if (column.type === 'enum') assert.equal(actual.udt_name, column.enumName);
      if (column.notNull) assert.equal(actual.is_nullable, 'NO');
    }
  }
  console.log('OK: nomes físicos, enums e nulabilidade obrigatória conferidos no catálogo.');

  stage = 'provisionamento: consulta inicial';
  const empty = await payload.find({ collection, limit: 1, overrideAccess: true });
  assert.equal(empty.totalDocs, 0);
  const data = { email, password, role: 'administrator', status: 'active' };
  stage = 'provisionamento: recusa de cadastro';
  await assert.rejects(
    payload.create({ collection, data: { ...data }, overrideAccess: false }),
    forbidden,
  );
  // Único chamador privilegiado: fixture fixa, sem entrada de usuário ou rota HTTP.
  stage = 'provisionamento: criação privilegiada';
  const created = await payload.create({
    collection,
    data: { ...data },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  const id = created.id;
  stage = 'provisionamento: leitura persistida';
  const stored = await payload.findByID({
    collection,
    id,
    overrideAccess: true,
    showHiddenFields: true,
  });
  stage = 'provisionamento: papel e estado';
  assert.ok(stored.role === 'administrator' && stored.status === 'active');
  stage = 'provisionamento: estado de verificação';
  assert.equal(stored._verified, false);
  stage = 'provisionamento: token de verificação';
  const verificationToken = stored._verificationToken;
  assert.ok(typeof verificationToken === 'string' && verificationToken.length > 0);
  console.log('OK: provisionamento sintético e recusa de cadastro sem privilégio.');

  stage = 'bootstrap nativo';
  await assert.rejects(
    registerFirstUserOperation({
      collection: payload.collections[collection],
      req: await createLocalReq({}, payload),
      data: { ...data, email: 'second-ci@example.invalid' },
    }),
    forbidden,
  );

  stage = 'verificação de e-mail';
  const login = (value) =>
    payload.login({ collection, data: { email, password: value }, overrideAccess: false });
  stage = 'verificação: login não verificado';
  await assert.rejects(login(password), (error) => error?.name === 'UnverifiedEmail');
  stage = 'verificação: token inválido';
  await assert.rejects(
    payload.verifyEmail({ collection, token: randomBytes(20).toString('hex') }),
    forbidden,
  );
  stage = 'verificação: consumo válido';
  assert.equal(await payload.verifyEmail({ collection, token: verificationToken }), true);
  stage = 'verificação: replay';
  await assert.rejects(payload.verifyEmail({ collection, token: verificationToken }), forbidden);
  console.log('OK: verificação nativa, token inválido e replay sequencial recusados.');

  stage = 'login: senha incorreta';
  await assert.rejects(
    login(randomBytes(32).toString('hex')),
    (error) => error?.name === 'AuthenticationError',
  );
  stage = 'login: senha válida';
  const result = await login(password);
  assert.ok(typeof result.token === 'string' && result.token.length > 0);
  assert.ok(result.user?.id === id);
  stage = 'login: reconhecimento da sessão JWT';
  const { user } = await authenticate(result.token);
  assert.ok(user?.id === id && user.collection === collection);
  assert.ok(typeof user._sid === 'string' && user._sid.length > 0);
  stage = 'login: negação administrativa';
  assert.equal(permitsNativeAction({ ...user, assurance: 'password' }, 'admin.access'), false);
  assert.equal(await payload.collections[collection].config.access.admin({ req: { user } }), false);
  stage = 'login: recusa de leitura';
  await assert.rejects(payload.find({ collection, user, overrideAccess: false }), forbidden);
  stage = 'login: recusa de alteração de papel';
  await assert.rejects(
    payload.update({ collection, id, user, data: { role: 'author' }, overrideAccess: false }),
    forbidden,
  );
  console.log('OK: login e sessão nativos sem permissão administrativa ou alteração de papel.');

  stage = 'logout';
  assert.equal(
    await logoutOperation({
      collection: payload.collections[collection],
      req: await createLocalReq({ user }, payload),
    }),
    true,
  );
  stage = 'logout: rejeição do token';
  const revoked = await authenticate(result.token);
  assert.equal(revoked.user, null);
  stage = 'logout: preservação da conta';
  const final = await payload.find({ collection, limit: 2, overrideAccess: true });
  assert.equal(final.totalDocs, 1);
  assert.equal(final.docs[0].role, 'administrator');
  console.log('OK: logout nativo revogou a sessão e preservou a conta.');
} catch (error) {
  console.error('Falha na prova de autenticação nativa: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  if (payload) {
    try {
      await payload.destroy();
    } catch (error) {
      console.error('Falha no encerramento: ' + describeNativeFailure(error));
      process.exitCode = 1;
    }
  }
}
