import { sql } from '@payloadcms/db-postgres';
import { createLocalReq } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import { createNativeBootstrapAdapter } from './native-bootstrap.mts';

export { BootstrapClosed } from './native-bootstrap.mts';

// Internal experimental framework binding; no HTTP entry point.
export const bootstrapNativeAdministrator = createNativeBootstrapAdapter({
  readEnvironment: readProbeEnvironment,
  allowed: isPersistenceFixtureAllowed,
  statements: () => ({
    lockTimeout: sql`SET LOCAL lock_timeout = '5s'`,
    statementTimeout: sql`SET LOCAL statement_timeout = '10s'`,
    marker: sql`
      SELECT consumed FROM public.ntc_identity_bootstrap
      WHERE singleton = 1 FOR UPDATE
    `,
    existing: sql`SELECT EXISTS (SELECT 1 FROM public.users) AS present`,
    consume: (administratorID) => sql`
      UPDATE public.ntc_identity_bootstrap
      SET consumed = true, administrator_id = ${administratorID}
      WHERE singleton = 1 AND consumed = false
    `,
  }),
  createRequest: (payload, transactionID) => createLocalReq({ req: { transactionID } }, payload),
  createUser: (payload, options) => payload.create(options),
});
