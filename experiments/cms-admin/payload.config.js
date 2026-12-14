import { resolve } from 'node:path';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { pt } from '@payloadcms/translations/languages/pt';
import { buildConfig } from 'payload';
import { adminOrigin, readAdminEnvironment } from './environment.mjs';

const { connectionString, secret } = readAdminEnvironment();

export default buildConfig({
  secret,
  telemetry: false,
  serverURL: adminOrigin,
  cors: [adminOrigin],
  csrf: [adminOrigin],
  i18n: {
    fallbackLanguage: 'pt',
    supportedLanguages: { pt },
  },
  admin: {
    meta: { titleSuffix: ' | NTC / UNIFEI' },
    components: {
      graphics: {
        Logo: '/app/(payload)/branding/Brand.jsx#Logo',
        Icon: '/app/(payload)/branding/Brand.jsx#Icon',
      },
      beforeLogin: ['/app/(payload)/branding/Brand.jsx#LoginIntro'],
      beforeDashboard: ['/app/(payload)/branding/Brand.jsx#DashboardIntro'],
    },
    importMap: { baseDir: process.cwd() },
  },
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
    migrationDir: resolve(process.cwd(), 'migrations'),
    push: false,
  }),
  typescript: { outputFile: resolve(process.cwd(), 'payload-types.ts') },
});
