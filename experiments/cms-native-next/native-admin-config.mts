import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig } from 'payload';
import type { CollectionConfig } from 'payload';
import { createAdminContentBoundary } from './admin-content-boundary.mts';
import { cookiePrefix } from './native-session-cookie.mts';
import { readNativeNextEnvironment } from './native-next-environment.mts';
import { nativeAdminStrategy, resolveNativeAdminUser } from './native-admin-session.mts';

const { connectionString, origin, secret } = readNativeNextEnvironment();
if (process.env.NTC_CMS_INTEGRATED_FIXTURE !== '1') {
  throw new Error('Apresentação de conteúdo exclusiva da fixture integrada.');
}
const boundary = createAdminContentBoundary();
const collections: CollectionConfig[] = boundary.collections.map((collection) => ({
  ...collection,
  admin: { ...collection.admin, hidden: true },
}));
const users = collections[0];
if (users?.slug !== 'users' || typeof users.auth !== 'object') {
  throw new Error('Configuração de autenticação do painel incompatível.');
}
users.auth = {
  ...users.auth,
  // Manter os campos físicos; impedir fallback JWT de senha nesta apresentação.
  disableLocalStrategy: { enableFields: true },
  strategies: [
    {
      name: nativeAdminStrategy,
      authenticate: async ({ headers }) => ({ user: await resolveNativeAdminUser(headers) }),
    },
  ],
  removeTokenFromResponses: true,
};
users.access = {
  ...users.access,
  admin: async ({ req }) => {
    if (!req?.user || !req.headers) return false;
    const user = await resolveNativeAdminUser(req.headers);
    return !!user && user.id === req.user.id && req.user.collection === 'users';
  },
};

// Mesma coleção users e banco sintético. Esta instância apenas renderiza o painel.
const config = buildConfig({
  ...boundary,
  collections,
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
        Icon: '/app/ntc-native-admin/branding/Brand.jsx#Icon',
      },
      views: {
        dashboard: { Component: '/app/ntc-native-admin/Dashboard.jsx#Dashboard' },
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
