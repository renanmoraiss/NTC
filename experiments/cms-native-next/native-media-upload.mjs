import { getPayload } from 'payload';
import { admitNativeHttp } from './native-admission.mts';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { readSessionCookie } from './native-session-cookie.mts';
import { SessionDenied } from './native-session-transactions.mjs';
import { auditSecurity } from './native-security-events.mts';
import { ingestPrivateMedia } from './native-private-media.mts';
import { createNativeMediaUploadAdapter } from './native-media-upload.mts';

export { privateUploadPath } from './native-media-upload.mts';

// Adaptador interno: dependências fixas, não controladas pelo transporte.
export const dispatchPrivateUpload = createNativeMediaUploadAdapter({
  enabled: () => process.env.NTC_CMS_INTEGRATED_FIXTURE === '1',
  load: getPayload,
  admit: admitNativeHttp,
  readToken: readSessionCookie,
  SessionDenied,
  createMfa: createNativeMfaService,
  ingest: ingestPrivateMedia,
  audit: (payload, action, outcome) => auditSecurity(payload.db.pool, action, outcome),
});
