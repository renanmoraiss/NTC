import { cache } from 'react';
import { getPayload } from 'payload';
import { buildNativeHttpConfig } from './native-http-boundary.mjs';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { readNativeAdminToken } from './native-admin-session-headers.mts';
import { createNativeAdminSessionAdapter } from './native-admin-session.mts';
import { admitNativeHttp } from './native-admission.mts';
import { readNativeNextEnvironment, readNativeNextMfaContext } from './native-next-environment.mts';

// A instância nativa fechada permanece a única autoridade. Cache apenas por render React.
export const resolveNativeAdminUser = createNativeAdminSessionAdapter({
  readEnvironment: readNativeNextEnvironment,
  readContext: readNativeNextMfaContext,
  build: buildNativeHttpConfig,
  load: getPayload,
  cache,
  readToken: readNativeAdminToken,
  admit: admitNativeHttp,
  createMfa: createNativeMfaService,
});
