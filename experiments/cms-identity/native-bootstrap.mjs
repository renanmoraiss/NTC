import { sql } from '@payloadcms/db-postgres';
import { createLocalReq } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import {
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

  let transaction;
  function execute(transactionID, statement) {
    if (db.sessions[transactionID]?.db !== transaction || !transaction) {
      throw new Error('Transação obrigatória encerrada.');
    }
    return db.execute({ db: transaction, sql: statement });
  }

  return runBootstrapCore(credentials, {
    begin: () => db.beginTransaction({ isolationLevel: 'read committed' }),
    lockTimeout(transactionID) {
      transaction = db.sessions[transactionID]?.db;
      if (!transaction) throw new Error('Transação obrigatória ausente.');
      return execute(transactionID, sql`SET LOCAL lock_timeout = '5s'`);
    },
    statementTimeout: (id) => execute(id, sql`SET LOCAL statement_timeout = '10s'`),
    marker: (id) => execute(id, sql`
      SELECT consumed FROM public.ntc_identity_bootstrap
      WHERE singleton = 1 FOR UPDATE
    `),
    existing: (id) => execute(id, sql`SELECT EXISTS (SELECT 1 FROM public.users) AS present`),
    async create(transactionID, credentials) {
      const req = await createLocalReq({ req: { transactionID } }, payload);
      const created = await payload.create({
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
      });
      return { id: created.id, transactionID: req.transactionID };
    },
    consume: (id, administratorID) => execute(id, sql`
      UPDATE public.ntc_identity_bootstrap
      SET consumed = true, administrator_id = ${administratorID}
      WHERE singleton = 1 AND consumed = false
    `),
    commit: (id) => db.commitTransaction(id),
    rollback: (id) => db.rollbackTransaction(id),
    persisted: (administratorID, email) =>
      db.pool.query(
        'SELECT b.administrator_id FROM public.ntc_identity_bootstrap b ' +
          'JOIN public.users u ON u.id = b.administrator_id ' +
          'WHERE b.singleton = 1 AND b.consumed AND u.id = $1 AND u.email = $2 ' +
          "AND u.role = 'administrator' AND u.status = 'active' AND u._verified IS FALSE",
        [administratorID, email],
      ),
  });
}
