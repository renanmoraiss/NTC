import { getPayload } from 'payload';
import { admitNativeHttp } from './native-admission.mts';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { readSessionCookie } from './native-session-cookie.mts';
import { SessionDenied } from './native-session-transactions.mjs';
import { auditSecurity } from './native-security-events.mts';
import { ingestPrivateMedia } from './native-private-media.mts';

import { runPrivateUpload } from './native-media-upload-core.mts';
import { createNativeUploadAuthority } from './native-media-upload-authority.mts';
export { privateUploadPath } from './native-media-upload-core.mts';

// Adaptador interno: dependências fixas, não controladas pelo transporte.
export async function dispatchPrivateUpload(request, { config, cacheKey, mfaContext }) {
  return runPrivateUpload(request, {
    enabled: process.env.NTC_CMS_INTEGRATED_FIXTURE === '1',
    load: () => getPayload({ config, key: cacheKey }),
    admit: (payload) => admitNativeHttp(payload, mfaContext.admissionKey),
    readToken: readSessionCookie,
    SessionDenied,
    authority(payload) {
      const mfa = createNativeMfaService(payload, mfaContext);
      return createNativeUploadAuthority({
        check: (token) => mfa.authorize(token, 'media.ingest'),
        store: (token, input) => mfa.authorize(token, 'media.ingest', undefined, (client, actor) =>
          ingestPrivateMedia(client, actor, input),
        ),
      });
    },
    audit: (payload, action, outcome) => auditSecurity(payload.db.pool, action, outcome),
  });
}
