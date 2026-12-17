import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig } from 'payload';
import { createAdminContentBoundary } from './admin-content-boundary.mjs';
import { cookiePrefix } from './native-session-cookie.mts';
import { readNativeNextEnvironment } from './native-next-environment.mts';
import { resolveNativeAdminUser } from './native-admin-session.mjs';
import { buildNativeAdminPresentation } from './native-admin-config.mts';

// Mesma coleção users e banco sintético. Esta instância apenas renderiza o painel.
export default buildNativeAdminPresentation({
  readEnvironment: readNativeNextEnvironment,
  integrated: () => process.env.NTC_CMS_INTEGRATED_FIXTURE === '1',
  createBoundary: createAdminContentBoundary,
  cookiePrefix,
  resolveIdentity: resolveNativeAdminUser,
  makeDatabase: postgresAdapter,
  build: buildConfig,
});
