import { sql } from '@payloadcms/db-postgres';
import { createLocalReq, executeAuthStrategies, logoutOperation } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import {
  auditNativeSession,
  confirmNativeSessionAbsent,
  confirmsSessionPresence,
  readPersistedNativeSession,
} from './native-session-persistence.mts';
import { authenticateNativeSession } from './native-session-authentication.mts';
import { loginInNativeTransaction, logoutInNativeTransaction } from './native-session-operations.mts';
import { SessionDenied } from './native-session-service.mts';
import { createNativeSessionAdapter } from './native-session-adapter.mts';
export { SessionDenied } from './native-session-service.mts';
import { runNativeLockedSession } from './native-session-lock.mts';
import { requireNativeSessionFixture } from './native-session-fixture.mts';
import { runPayloadSessionTransaction } from './native-session-transaction-core.mts';

function requireClosed(payload) {
  const { connectionString } = readProbeEnvironment();
  requireNativeSessionFixture(payload, connectionString, isPersistenceFixtureAllowed());
}

async function inTransaction(payload, work) {
  return runPayloadSessionTransaction(
    payload.db,
    {
      lockTimeout: sql`SET LOCAL lock_timeout = '5s'`,
      statementTimeout: sql`SET LOCAL statement_timeout = '10s'`,
      bootstrapLock: sql`
        SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE
      `,
    },
    () => new SessionDenied(),
    work,
  );
}

async function nativeUser(payload, token, transactionID, guard) {
  return authenticateNativeSession(
    token,
    transactionID,
    {
      createRequest: (headers, id) => createLocalReq({ req: { transactionID: id, headers } }, payload),
      authenticate: (headers, req) =>
        executeAuthStrategies({ payload, headers, req, canSetHeaders: false }),
    },
    guard,
  );
}

async function persistedSession(payload, user) {
  return readPersistedNativeSession((query, values) => payload.db.pool.query(query, values), user);
}

async function auditSession(execute, action, id) {
  return auditNativeSession(
    ([eventId, name, outcome, actor, target]) => execute(sql`
      INSERT INTO ntc_security.events(id, action, outcome, actor_id, target_id)
      VALUES (${eventId}, ${name}, ${outcome}, ${actor}, ${target})
    `),
    action,
    id,
  );
}

// A prova não recebe req, contexto, overrideAccess, papel ou assurance do chamador.
export const {
  loginNativeSession,
  logoutNativeSession,
  inspectNativeSession,
  withNativeSessionLock,
} = createNativeSessionAdapter({
    requireClosed,
    authenticate: nativeUser,
    persisted: persistedSession,
    async absent(payload, id, sid) {
      return confirmNativeSessionAbsent(
        (query, values) => payload.db.pool.query(query, values),
        id,
        sid,
      );
    },
    transaction: (payload, work) => inTransaction(payload, async ({ id, execute, guard }) =>
      work({
        async account(email) {
          const account = await execute(sql`
            SELECT id, status, _verified FROM public.users WHERE email = ${email}
          `);
          return account.rows[0];
        },
        async login(email, password) {
          // Não bloquear a linha users: incremento de falhas nativo usa outra conexão.
          return loginInNativeTransaction(
            id,
            guard,
            (transactionID) => createLocalReq({ req: { transactionID } }, payload),
            (req) =>
              payload.login({
                collection: 'users',
                data: { email, password },
                overrideAccess: false,
                req,
              }),
          );
        },
        authenticate: (token) => nativeUser(payload, token, id, guard),
        async present(authenticated) {
          const valid = await execute(sql`
            SELECT EXISTS (SELECT 1 FROM public.users_sessions
            WHERE _parent_id = ${authenticated.id} AND id = ${authenticated._sid}
            AND expires_at > clock_timestamp()) AS present
          `);
          return confirmsSessionPresence(valid, true);
        },
        async logout(authenticated) {
          return logoutInNativeTransaction(
            id,
            guard,
            (transactionID) => createLocalReq({ user: authenticated, req: { transactionID } }, payload),
            (req) => logoutOperation({ collection: payload.collections.users, req }),
          );
        },
        audit: (action, accountId) => auditSession(execute, action, accountId),
      }),
    ),
    // The callback is internal; the original lock authenticates and commits.
    locked: (payload, token, work) =>
      runNativeLockedSession(payload.db.pool, (value) => nativeUser(payload, value), token, work),
});
