import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { postgresAdapter } from '@payloadcms/db-postgres';
import pg from 'pg';
import {
  buildConfig,
  createLocalReq,
  executeAccess,
  getPayload,
  type Access,
  type CollectionConfig,
  type Payload,
} from 'payload';
import { createAdminContentBoundary } from './admin-content-boundary.mts';
import { createContentBoundary } from './content-model.mts';
import {
  isLocalPersistenceAllowed,
  isPersistenceFixtureAllowed,
  readProbeEnvironment,
} from './environment.mts';
import { describeNativeFailure } from './native-auth-diagnostics.mts';

if (
  process.argv.length !== 2 ||
  !isPersistenceFixtureAllowed() ||
  (isLocalPersistenceAllowed()
    ? process.env.NTC_CMS_MODEL_LOCAL !== '1'
    : process.env.NTC_CMS_MODEL_CI !== '1') ||
  process.env.NODE_ENV !== 'development' ||
  process.env.PAYLOAD_DROP_DATABASE ||
  process.env.PAYLOAD_FORCE_DRIZZLE_PUSH ||
  process.env.PAYLOAD_MIGRATING
) {
  throw new Error('Composição administrativa exclusiva da prova de modelagem descartável.');
}

const url = new URL(readProbeEnvironment().connectionString);
url.pathname = '/ntc_cms_model_poc';
const connectionString = url.href;
const poolOptions = {
  connectionString,
  connectionTimeoutMillis: 5000,
  options: '-c default_transaction_read_only=on',
};
let payload: Payload | undefined;
let stage = 'precondições do banco sintético';

try {
  const client = new pg.Client(poolOptions);
  await client.connect();
  try {
    const guard = await client.query<{ allowed: boolean }>(`
      SELECT current_database() = 'ntc_cms_model_poc'
        AND current_user = 'ntc_cms_poc'
        AND session_user = current_user
        AND current_setting('transaction_read_only') = 'on'
        AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
        AND NOT rolreplication AND NOT rolbypassrls
        AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid)
        AND EXISTS (
          SELECT 1 FROM pg_database d WHERE d.datname = current_database() AND d.datdba = r.oid
        )
        AND NOT EXISTS (
          SELECT 1 FROM pg_namespace WHERE nspname NOT LIKE 'pg_%'
            AND nspname NOT IN ('public', 'information_schema')
        ) AS allowed
      FROM pg_roles r WHERE r.rolname = current_user
    `);
    assert.equal(guard.rows[0]?.allowed, true);
    const fixture = await client.query<{ allowed: boolean }>(`
      SELECT (SELECT count(*) FROM users) = 1
        AND EXISTS (SELECT 1 FROM users WHERE email = 'model-author@example.invalid')
        AND (SELECT count(*) FROM entries) = 2
        AND EXISTS (
          SELECT 1 FROM entries WHERE slug = 'fixture-page' AND title = 'Página sintética'
        )
        AND (
          SELECT count(*) = 1 AND bool_and(name = 'dev' AND batch = -1)
          FROM payload_migrations
        ) AS allowed
    `);
    assert.equal(fixture.rows[0]?.allowed, true);
  } finally {
    await client.end();
  }

  stage = 'configuração real do Payload';
  const boundary = createAdminContentBoundary();
  const original = createContentBoundary();
  const config = await buildConfig({
    ...boundary,
    secret: randomBytes(32).toString('hex'),
    telemetry: false,
    logger: { options: { level: 'silent' } },
    typescript: { autoGenerate: false },
    db: postgresAdapter({
      pool: { ...poolOptions, max: 2 },
      push: false,
      disableCreateDatabase: true,
    }),
  });
  config.endpoints = [];
  assert.equal(config.admin.disable, true);
  assert.equal(config.admin.user, 'users');
  assert.equal(config.graphQL.disable, true);
  assert.equal(config.i18n.fallbackLanguage, 'pt');
  assert.equal(config.admin.meta.titleSuffix, ' | NTC / UNIFEI');
  assert.deepEqual(
    config.collections.filter(({ auth }) => auth).map(({ slug }) => slug),
    ['users'],
  );

  const reader = await getPayload({ config, key: 'admin-content-read-only' });
  payload = reader;
  const readOnly = await reader.db.pool.query<{ default_transaction_read_only: 'on' | 'off' }>(
    'SHOW default_transaction_read_only',
  );
  assert.equal(readOnly.rows[0]?.default_transaction_read_only, 'on');

  stage = 'coleções nativas e negativas de acesso';
  const forged = {
    id: 1,
    collection: 'users',
    role: 'administrator',
    status: 'active',
    assurance: 'mfa',
  };
  const req = await createLocalReq({ user: forged }, reader);
  for (const source of original.collections) {
    const collection = reader.collections[source.slug]?.config;
    const expected: CollectionConfig | undefined = boundary.collections.find(
      ({ slug }) => slug === source.slug,
    );
    assert.ok(collection && expected?.admin && source.access);
    assert.equal(collection.endpoints, false);
    assert.equal(collection.admin.group, expected.admin.group);
    assert.deepEqual(collection.admin.defaultColumns, expected.admin.defaultColumns);
    for (const action of Object.keys(source.access) as (keyof typeof collection.access)[]) {
      const access: Access | undefined = collection.access[action];
      assert.ok(access);
      assert.equal(
        await executeAccess({ req, collectionConfig: collection, disableErrors: true }, access),
        false,
      );
    }
    if (source.slug === 'users') continue;
    for (const user of [null, forged]) {
      await assert.rejects(
        payload.find({ collection: source.slug, user, overrideAccess: false, depth: 0 }),
        (error: unknown) =>
          error instanceof Error &&
          error.name === 'Forbidden' &&
          'status' in error &&
          error.status === 403,
      );
    }
  }

  stage = 'releitura de versões da fixture';
  // Leitura privilegiada exclusiva da fixture sintética, sem endpoint e sem escrita.
  const find = (draft: boolean) =>
    reader.find({
      collection: 'entries',
      where: { slug: { equals: 'fixture-page' } },
      overrideAccess: true,
      draft,
      depth: 0,
      limit: 1,
    });
  const published = await find(false);
  const draft = await find(true);
  assert.equal(published.docs[0]?.title, 'Página sintética');
  assert.equal(draft.docs[0]?.title, 'Rascunho não publicado');
  assert.equal(published.docs[0]?.id, draft.docs[0]?.id);
  console.log(
    'OK: 11 coleções compostas, identidade única e acesso negado em PostgreSQL somente leitura.',
  );
} catch (error) {
  console.error('Falha na composição administrativa: ' + stage);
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
