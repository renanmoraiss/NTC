import { postgresAdapter } from '@payloadcms/db-postgres';
import { pt } from '@payloadcms/translations/languages/pt';
import { buildConfig } from 'payload';
import { createNativeMfaBoundary } from './native-mfa-boundary.mjs';
import { cookiePrefix } from './native-session-cookie.mjs';
import { readNativeNextEnvironment } from './native-next-environment.mjs';
import { resolveNativeAdminUser } from './native-admin-session.mjs';

const { connectionString, origin, secret } = readNativeNextEnvironment();
const boundary = createNativeMfaBoundary();
const users = boundary.collections[0];
users.auth = {
  ...users.auth,
  // Manter os campos físicos; impedir fallback JWT de senha nesta apresentação.
  disableLocalStrategy: { enableFields: true },
  strategies: [
    {
      name: 'ntc-native-mfa',
      authenticate: async ({ headers }) => ({ user: await resolveNativeAdminUser(headers) }),
    },
  ],
  removeTokenFromResponses: true,
};
users.admin = { ...users.admin, hidden: true };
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
  secret,
  serverURL: origin,
  cookiePrefix,
  cors: [origin],
  csrf: [origin],
  telemetry: false,
  logger: { options: { level: 'silent' } },
  typescript: { autoGenerate: false },
  i18n: { fallbackLanguage: 'pt', supportedLanguages: { pt } },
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
