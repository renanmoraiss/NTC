import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig } from 'payload';
import { createContentBoundary } from './content-model.mjs';
import { createProvenanceCollection } from './provenance-proof.mjs';

const database = 'ntc_cms_provenance_poc';
const env = process.env;
if (
  env.NTC_CMS_PROVENANCE_POC !== '1' ||
  env.NODE_ENV !== 'development' ||
  env.VERCEL ||
  env.CI ||
  env.GITHUB_ACTIONS ||
  env.PAYLOAD_DROP_DATABASE ||
  env.PAYLOAD_FORCE_DRIZZLE_PUSH ||
  env.NTC_CMS_MEDIA_POC ||
  env.NTC_CMS_MEDIA_DATABASE_URL ||
  env.NTC_CMS_BATCH_POC ||
  env.NTC_CMS_BATCH_DATABASE_URL ||
  env.NTC_CMS_IMPORT_POC ||
  env.NTC_CMS_IMPORT_DATABASE_URL ||
  env.NTC_CMS_POC_DATABASE_URL ||
  env.DATABASE_URL
)
  throw new Error('Use exclusively a local disposable import proof.');

let url;
try {
  url = new URL(env.NTC_CMS_PROVENANCE_DATABASE_URL);
} catch {
  throw new Error('Invalid disposable database URL.');
}
if (
  !['postgres:', 'postgresql:'].includes(url.protocol) ||
  url.hostname !== '127.0.0.1' ||
  url.port !== '5432' ||
  url.username !== database ||
  url.pathname !== '/' + database ||
  !url.password ||
  url.search ||
  url.hash
)
  throw new Error('Wrong disposable database or role.');

const connectionString = url.href;
const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
await client.connect();
try {
  const result = await client.query(`
    SELECT current_database() = 'ntc_cms_provenance_poc'
      AND current_user = 'ntc_cms_provenance_poc'
      AND session_user = current_user
      AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
      AND NOT rolreplication AND NOT rolbypassrls
      AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid)
      AND NOT EXISTS (
        SELECT 1 FROM pg_namespace
        WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('public', 'information_schema')
      )
      AND EXISTS (
        SELECT 1 FROM pg_database d WHERE d.datname = current_database()
          AND d.datdba = r.oid
          AND shobj_description(d.oid, 'pg_database') = 'ntc-cms-provenance-disposable-v1'
      ) AS allowed
    FROM pg_roles r WHERE r.rolname = current_user
  `);
  if (result.rows[0]?.allowed !== true) throw new Error('Disposable database guard rejected.');
} finally {
  await client.end();
}

const boundary = createContentBoundary();
boundary.collections.push(createProvenanceCollection());
const config = await buildConfig({
  ...boundary,
  secret: randomBytes(32).toString('hex'),
  telemetry: false,
  logger: { options: { level: 'silent' } },
  typescript: { autoGenerate: false },
  db: postgresAdapter({
    pool: { connectionString, max: 4, connectionTimeoutMillis: 5000 },
    migrationDir: fileURLToPath(new URL('./import-migrations', import.meta.url)),
    push: false,
    disableCreateDatabase: true,
    transactionOptions: { isolationLevel: 'serializable' },
  }),
});
config.endpoints = [];
export default config;
