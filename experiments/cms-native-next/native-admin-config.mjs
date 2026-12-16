import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig } from 'payload';
import { createAdminContentBoundary } from './admin-content-boundary.mjs';
import { cookiePrefix } from './native-session-cookie.mts';
import { readNativeNextEnvironment } from './native-next-environment.mts';
import { resolveNativeAdminUser } from './native-admin-session.mjs';
import { createNativeAdminPresentationAccess } from './native-admin-presentation-access.mts';

const { connectionString, origin, secret } = readNativeNextEnvironment();
if (process.env.NTC_CMS_INTEGRATED_FIXTURE !== '1') {
  throw new Error('Apresentação de conteúdo exclusiva da fixture integrada.');
}
const boundary = createAdminContentBoundary();
for (const collection of boundary.collections) {
  collection.admin = { ...collection.admin, hidden: true };
}
const users = boundary.collections[0];
const presentationAccess = createNativeAdminPresentationAccess(resolveNativeAdminUser);
users.auth = {
  ...users.auth,
  // Manter os campos físicos; impedir fallback JWT de senha nesta apresentação.
  disableLocalStrategy: { enableFields: true },
  strategies: [
    {
      name: 'ntc-native-mfa',
      authenticate: presentationAccess.authenticate,
    },
  ],
  removeTokenFromResponses: true,
};
users.admin = { ...users.admin, hidden: true };
users.access = {
  ...users.access,
  admin: presentationAccess.admin,
};

// Mesma coleção users e banco sintético. Esta instância apenas renderiza o painel.
const config = buildConfig({
  ...boundary,
  secret,
  serverURL: origin,
  cookiePrefix,
  cors: [origin],
  csrf: [origin],
  telemetry: false,
  logger: { options: { level: 'silent' } },
  typescript: { autoGenerate: false },
  routes: { admin: '/ntc-native-admin' },
  admin: {
    ...boundary.admin,
    disable: false,
    autoLogin: false,
    autoRefresh: false,
    avatar: 'default',
    meta: { titleSuffix: ' | NTC / UNIFEI' },
    importMap: { autoGenerate: false },
    components: {
      graphics: {
        Icon: '/app/ntc-native-admin/branding/Brand.tsx#Icon',
      },
      views: {
        dashboard: { Component: '/app/ntc-native-admin/Dashboard.tsx#Dashboard' },
      },
    },
  },
  db: postgresAdapter({
    pool: {
      connectionString,
      max: 2,
      connectionTimeoutMillis: 5000,
      options: '-c default_transaction_read_only=on',
    },
    push: false,
    disableCreateDatabase: true,
  }),
}).then((sanitized) => {
  sanitized.endpoints = [];
  return sanitized;
});

export default config;
