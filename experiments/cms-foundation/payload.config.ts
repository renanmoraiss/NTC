import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig } from 'payload';
import { readProbeEnvironment } from './environment.mts';

const { connectionString } = readProbeEnvironment();

export default buildConfig({
  secret: randomBytes(32).toString('hex'),
  telemetry: false,
  admin: { disable: true },
  graphQL: { disable: true },
  collections: [
    {
      slug: 'foundation-probes',
      access: {
        create: () => false,
        read: () => false,
        update: () => false,
        delete: () => false,
      },
      fields: [{ name: 'label', type: 'text', required: true }],
    },
  ],
  db: postgresAdapter({
    pool: { connectionString, max: 2, connectionTimeoutMillis: 5000 },
    migrationDir: fileURLToPath(new URL('./migrations', import.meta.url)),
    push: false,
  }),
  typescript: { outputFile: fileURLToPath(new URL('./payload-types.ts', import.meta.url)) },
});
