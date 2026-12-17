import { sql } from '@payloadcms/db-postgres';
import { createLocalReq } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import {
  createBootstrapPorts,
  readBootstrapInput,
  requireBootstrapConfig,
  runBootstrapCore,
} from './native-bootstrap-core.mts';
export { BootstrapClosed } from './native-bootstrap-core.mts';

// Fronteira interna experimental, sem rota ou chamada a partir de dados HTTP.
export async function bootstrapNativeAdministrator(payload, input) {
  const { connectionString } = readProbeEnvironment();
  if (!isPersistenceFixtureAllowed()) {
    throw new Error('Bootstrap experimental não autorizado.');
  }
  const credentials = readBootstrapInput(input);
  const db = payload.db;
  const users = payload.collections.users?.config;
  requireBootstrapConfig(
    {
      connectionString: db.poolOptions?.connectionString,
      adminDisabled: payload.config.admin.disable,
      graphQLDisabled: payload.config.graphQL.disable,
      endpoints: users?.endpoints,
      verify: users?.auth?.verify,
      useSessions: users?.auth?.useSessions,
    },
    connectionString,
  );

  return runBootstrapCore(
    credentials,
    createBootstrapPorts(
      db,
      {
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
      },
      (transactionID) => createLocalReq({ req: { transactionID } }, payload),
      (req, credentials) =>
        payload.create({
          collection: 'users',
          data: {
            email: credentials.email,
            password: credentials.password,
            role: 'administrator',
            status: 'active',
          },
          overrideAccess: true,
          disableVerificationEmail: true,
          req,
        }),
      (administratorID, email) =>
        db.pool.query(
          'SELECT b.administrator_id FROM public.ntc_identity_bootstrap b ' +
            'JOIN public.users u ON u.id = b.administrator_id ' +
            'WHERE b.singleton = 1 AND b.consumed AND u.id = $1 AND u.email = $2 ' +
            "AND u.role = 'administrator' AND u.status = 'active' AND u._verified IS FALSE",
          [administratorID, email],
        ),
    ),
  );
}
