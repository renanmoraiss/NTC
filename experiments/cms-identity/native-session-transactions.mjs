import { sql } from '@payloadcms/db-postgres';
import { createLocalReq, executeAuthStrategies, logoutOperation } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import { securityEvent } from './native-security-events.mts';
import { isNativeSessionToken } from './native-identity-inputs.mts';
import { createNativeSessionService, SessionDenied } from './native-session-service.mts';
export { SessionDenied } from './native-session-service.mts';
import { readLockedSession } from './native-mfa-rows.mts';
import { createNativeSessionQueue, runNativeSessionTransaction } from './native-session-execution.mts';

// Limitar a uma transação de sessão por instância: o contador de falhas nativo
// usa outra conexão fora da transação. O lock PostgreSQL coordena instâncias.
const enqueue = createNativeSessionQueue();

function requireClosed(payload) {
  const { connectionString } = readProbeEnvironment();
  const users = payload.collections.users?.config;
  if (
    !isPersistenceFixtureAllowed() ||
    payload.db.poolOptions?.connectionString !== connectionString ||
    payload.db.poolOptions?.max < 2 ||
    !Number.isInteger(payload.db.poolOptions?.max) ||
    payload.config.admin.disable !== true ||
    payload.config.graphQL.disable !== true ||
    users?.endpoints !== false ||
    !users.auth?.verify ||
    !users.auth?.useSessions ||
    users.auth.removeTokenFromResponses
  ) {
    throw new Error('Sessões experimentais não autorizadas.');
  }
}

async function serial(payload, work) {
  requireClosed(payload);
  return enqueue(payload, work);
}

async function inTransaction(payload, work) {
  const db = payload.db;
  const id = await db.beginTransaction({ isolationLevel: 'read committed' });
  if (!id) throw new Error('Transação de sessão indisponível.');
  try {
    const tx = db.sessions[id]?.db;
    if (!tx) throw new Error('Transação de sessão ausente.');
    const execute = (statement) => {
      if (db.sessions[id]?.db !== tx) throw new Error('Transação de sessão encerrada.');
      return db.execute({ db: tx, sql: statement });
    };
    await execute(sql`SET LOCAL lock_timeout = '5s'`);
    await execute(sql`SET LOCAL statement_timeout = '10s'`);
    const marker = await execute(sql`
      SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE
    `);
    if (marker.rows.length !== 1 || marker.rows[0].consumed !== true) throw new SessionDenied();
    const result = await work({ id, execute });
    if (db.sessions[id]?.db !== tx) throw new Error('Transação de sessão alterada.');
    await db.commitTransaction(id);
    return result;
  } catch (error) {
    await db.rollbackTransaction(id);
    throw error;
  }
}

async function nativeUser(payload, token, transactionID) {
  if (!isNativeSessionToken(token)) return null;
  const headers = new Headers({ Authorization: 'Bearer ' + token, DisableAutologin: 'true' });
  const req = await createLocalReq({ req: { transactionID, headers } }, payload);
  const { user } = await executeAuthStrategies({ payload, headers, req, canSetHeaders: false });
  if (
    user?.collection !== 'users' ||
    user.status !== 'active' ||
    user._verified !== true ||
    !Number.isSafeInteger(user.id) ||
    typeof user._sid !== 'string'
  ) {
    return null;
  }
  return user;
}

async function persistedSession(payload, user) {
  const result = await payload.db.pool.query(
    'SELECT EXISTS (SELECT 1 FROM public.users_sessions s JOIN public.users u ' +
      'ON u.id = s._parent_id WHERE u.id = $1 AND s.id = $2 AND s.expires_at > now() ' +
      "AND u.status = 'active' AND u._verified IS TRUE) AS present",
    [user.id, user._sid],
  );
  return result.rows[0]?.present === true;
}

async function auditSession(execute, action, id) {
  const [eventId, name, outcome, actor, target] = securityEvent(action, 'accepted', id, id);
  const result = await execute(sql`
    INSERT INTO ntc_security.events(id, action, outcome, actor_id, target_id)
    VALUES (${eventId}, ${name}, ${outcome}, ${actor}, ${target})
  `);
  if (result.rowCount !== 1) throw new Error('Auditoria de sessão não confirmada.');
}

// A prova não recebe req, contexto, overrideAccess, papel ou assurance do chamador.
function nativeSessionService(payload) {
  return createNativeSessionService({
    serial: (work) => serial(payload, work),
    requireClosed: () => requireClosed(payload),
    authenticate: (token) => nativeUser(payload, token),
    persisted: (user) => persistedSession(payload, user),
    async absent(id, sid) {
      const query =
        'SELECT EXISTS (SELECT 1 FROM public.users_sessions ' +
        'WHERE _parent_id = $1 AND id = $2) AS present';
      const result = await payload.db.pool.query(query, [id, sid]);
      return result.rows[0]?.present === false;
    },
    transaction: (work) => inTransaction(payload, async ({ id, execute }) =>
      work({
        async account(email) {
          const account = await execute(sql`
            SELECT id, status, _verified FROM public.users WHERE email = ${email}
          `);
          return account.rows[0];
        },
        async login(email, password) {
          // Não bloquear a linha users: incremento de falhas nativo usa outra conexão.
          const req = await createLocalReq({ req: { transactionID: id } }, payload);
          const login = await payload.login({
            collection: 'users',
            data: { email, password },
            overrideAccess: false,
            req,
          });
          return req.transactionID === id ? login.token : null;
        },
        authenticate: (token) => nativeUser(payload, token, id),
        async present(authenticated) {
          const valid = await execute(sql`
            SELECT EXISTS (SELECT 1 FROM public.users_sessions
            WHERE _parent_id = ${authenticated.id} AND id = ${authenticated._sid}
            AND expires_at > clock_timestamp()) AS present
          `);
          return valid.rows[0]?.present === true;
        },
        async logout(authenticated) {
          const options = { user: authenticated, req: { transactionID: id } };
          const req = await createLocalReq(options, payload);
          const collection = payload.collections.users;
          const loggedOut = await logoutOperation({ collection, req });
          return Boolean(loggedOut && req.transactionID === id);
        },
        audit: (action, accountId) => auditSession(execute, action, accountId),
      }),
    ),
  });
}

export async function loginNativeSession(payload, input, audit = false) {
  return nativeSessionService(payload).login(input, audit);
}

export async function logoutNativeSession(payload, token, audit = false) {
  return nativeSessionService(payload).logout(token, audit);
}

// Não é autorização para uma mutação: o resultado pode ficar obsoleto depois da leitura.
export async function inspectNativeSession(payload, token) {
  return nativeSessionService(payload).inspect(token);
}

// Somente chamadas internas confiáveis da prova CI. O callback não é entrada HTTP.
// O cliente pg confirma o commit; a fila reserva conexão para o JWT nativo.
export async function withNativeSessionLock(payload, token, work) {
  return serial(payload, () =>
    runNativeSessionTransaction(payload.db.pool, async (client) => {
      const identity = await client.query(
        "SELECT current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc' AS allowed",
      );
      if (identity.rows[0]?.allowed !== true) throw new SessionDenied();
      const marker = await client.query(
        'SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE',
      );
      if (marker.rows.length !== 1 || marker.rows[0].consumed !== true) throw new SessionDenied();
      const user = await nativeUser(payload, token);
      if (!user) throw new SessionDenied();
      const query = `
        SELECT u.id, s.id AS sid,
          s.created_at > clock_timestamp() - interval '5 minutes' AS fresh
        FROM public.users u JOIN public.users_sessions s ON s._parent_id = u.id
        WHERE u.id = $1 AND s.id = $2 AND s.expires_at > clock_timestamp()
          AND u.status = 'active' AND u._verified IS TRUE
        FOR UPDATE OF u, s
      `;
      const session = await client.query(query, [user.id, user._sid]);
      const locked = readLockedSession(session, user.id, user._sid);
      if (!locked) throw new SessionDenied();
      return work(client, locked);
    }),
  );
}
