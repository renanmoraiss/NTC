import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { postgresAdapter } from '@payloadcms/db-postgres';
import pg from 'pg';
import { buildConfig, getPayload } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mjs';
import { createNativeIdentityBoundary } from './native-identity-boundary.mts';
import { createContentCollections } from './content-model.mjs';
import { createProvenanceCollection } from './cms-migration/provenance-proof.mjs';
import { bootstrapNativeAdministrator } from './native-bootstrap.mjs';
import { describeNativeFailure } from './native-auth-diagnostics.mts';

const mode = process.argv[2];
if (
  process.argv.length !== 3 ||
  !['schema', 'bootstrap'].includes(mode) ||
  !isPersistenceFixtureAllowed() ||
  process.env.NTC_CMS_INTEGRATED_FIXTURE !== '1' ||
  process.env.NODE_ENV !== 'development' ||
  process.env.PAYLOAD_DROP_DATABASE ||
  process.env.PAYLOAD_FORCE_DRIZZLE_PUSH ||
  process.env.PAYLOAD_MIGRATING
) {
  throw new Error('Integração exclusiva do banco sintético descartável.');
}
const { connectionString } = readProbeEnvironment();
const pool = { connectionString, max: 4, connectionTimeoutMillis: 5000 };
const boundary = createNativeIdentityBoundary();
boundary.collections.push(...createContentCollections(), createProvenanceCollection(), {
  slug: 'foundation-probes',
  endpoints: false,
  admin: { hidden: true },
  access: {
    create: () => false,
    read: () => false,
    update: () => false,
    delete: () => false,
  },
  fields: [{ name: 'label', type: 'text', required: true }],
});

let payload;
try {
  // O banco histórico já foi isolado. Nunca aplicar push em banco não vazio.
  const client = new pg.Client(pool);
  await client.connect();
  try {
    const guard = await client.query(`
      SELECT current_database() = 'ntc_cms_poc'
        AND current_user = 'ntc_cms_poc'
        AND session_user = current_user
        AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
        AND NOT rolreplication AND NOT rolbypassrls
        AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid)
        AND EXISTS (
          SELECT 1 FROM pg_database WHERE datname = 'ntc_cms_history_poc'
        )
        AND NOT EXISTS (
          SELECT 1 FROM pg_namespace WHERE nspname NOT LIKE 'pg_%'
            AND nspname NOT IN ('public', 'information_schema')
        ) AS allowed
      FROM pg_roles r WHERE rolname = current_user
    `);
    assert.equal(guard.rows[0]?.allowed, true);
    if (mode === 'schema') {
      const count = await client.query(
        "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'",
      );
      assert.equal(count.rows[0]?.n, 0);
    }
  } finally {
    await client.end();
  }
  const config = await buildConfig({
    ...boundary,
    secret: randomBytes(32).toString('hex'),
    telemetry: false,
    logger: { options: { level: 'silent' } },
    typescript: { autoGenerate: false },
    db: postgresAdapter({ pool, push: mode === 'schema', disableCreateDatabase: true }),
  });
  config.endpoints = [];
  payload = await getPayload({ config, key: 'native-integrated-setup' });
  if (mode === 'schema') {
    for (const collection of createContentCollections()) {
      const empty = await payload.find({
        collection: collection.slug,
        overrideAccess: true,
        limit: 1,
      });
      assert.equal(empty.totalDocs, 0);
      const columns = await payload.db.pool.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1",
        [collection.slug],
      );
      const names = new Set(columns.rows.map(({ column_name }) => column_name));
      assert.ok(['id', 'owner_id', 'title', '_status'].every((name) => names.has(name)));
    }
    assert.equal((await payload.find({ collection: 'import-provenance', overrideAccess: true })).totalDocs, 0);
    const provenance = await payload.db.pool.query(
      "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'import_provenance'",
    );
    const types = new Map(provenance.rows.map((row) => [row.column_name, row.data_type]));
    for (const name of ['logical_key', 'physical_key', 'operation_fingerprint', 'data_fingerprint'])
      assert.equal(types.get(name), 'character varying');
    assert.equal(types.get('document_id'), 'numeric');
    assert.equal((await payload.find({ collection: 'users', overrideAccess: true })).totalDocs, 0);
    console.log('OK: modelo integrado vazio, identidade única e coleções reais.');
  } else {
    const result = await bootstrapNativeAdministrator(payload, {
      email: 'integrated-bootstrap@example.invalid',
      password: randomBytes(32).toString('hex'),
    });
    await payload.delete({ collection: 'users', id: result.id, overrideAccess: true });
    console.log('OK: bootstrap integrado consumido e conta sintética removida.');
  }
} catch (error) {
  console.error('Falha na preparação integrada: ' + mode);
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
