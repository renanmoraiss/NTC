import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig } from 'payload';
import { createAdminContentBoundary } from './admin-content-boundary.mjs';
import { cookiePrefix } from './native-session-cookie.mts';
import { readNativeNextEnvironment } from './native-next-environment.mts';
import { resolveNativeAdminUser } from './native-admin-session.mjs';
import { createNativeAdminPresentationAccess } from './native-admin-presentation-access.mts';
import { createNativeAdminConfigCore } from './native-admin-config-core.mts';

const { connectionString, origin, secret } = readNativeNextEnvironment();
if (process.env.NTC_CMS_INTEGRATED_FIXTURE !== '1') {
  throw new Error('Apresentação de conteúdo exclusiva da fixture integrada.');
}
const boundary = createAdminContentBoundary();
const presentationAccess = createNativeAdminPresentationAccess(resolveNativeAdminUser);

// Mesma coleção users e banco sintético. Esta instância apenas renderiza o painel.
const config = buildConfig(
  createNativeAdminConfigCore(
    boundary,
    { connectionString, origin, secret },
    cookiePrefix,
    presentationAccess,
    postgresAdapter,
  ),
).then((sanitized) => {
  sanitized.endpoints = [];
  return sanitized;
});

export default config;
