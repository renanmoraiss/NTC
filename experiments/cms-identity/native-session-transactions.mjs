import { sql } from '@payloadcms/db-postgres';
import { createLocalReq, executeAuthStrategies, logoutOperation } from 'payload';
import { readProbeEnvironment } from './environment.mjs';
import { securityEvent } from './native-security-events.mjs';

// Limitar a uma transação de sessão por instância: o contador de falhas nativo
// usa outra conexão fora da transação. O lock PostgreSQL coordena instâncias.
const queues = new WeakMap();

export class SessionDenied extends Error {
  constructor() {
    super('Sessão recusada.');
    this.name = 'SessionDenied';
  }
}

function requireClosed(payload) {
  const { connectionString } = readProbeEnvironment();
  const users = payload.collections.users?.config;
  if (
    process.env.CI !== 'true' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.RUNNER_OS !== 'Linux' ||
    process.env.NTC_CMS_PERSISTENCE_CI !== '1' ||
    process.env.VERCEL ||
    !/^ci-[a-f0-9]{32}$/.test(process.env.NTC_CMS_PERSISTENCE_LABEL ?? '') ||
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
  const previous = queues.get(payload) ?? Promise.resolve();
  const current = previous.then(work);
  const tail = current.catch(() => {});
  queues.set(payload, tail);
  try {
    return await current;
  } finally {
    if (queues.get(payload) === tail) queues.delete(payload);
  }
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
  if (
    typeof token !== 'string' ||
    token.length > 8192 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  ) {
    return null;
  }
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
export async function loginNativeSession(payload, input, audit = false) {
  if (
    !input ||
    Object.keys(input).sort().join(',') !== 'email,password' ||
    typeof input.email !== 'string' ||
    typeof input.password !== 'string' ||
    input.email.length > 254 ||
    input.password.length > 256
  ) {
    throw new SessionDenied();
  }
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  return serial(payload, async () => {
    const result = await inTransaction(payload, async ({ id, execute }) => {
      const account = await execute(sql`
        SELECT id, status, _verified FROM public.users WHERE email = ${email}
      `);
      const row = account.rows[0];
      if (!row || row.status !== 'active' || row._verified !== true) throw new SessionDenied();
      // Não bloquear a linha users: incremento de falhas nativo usa outra conexão.
      // A linha singleton já exclui alterações administrativas cooperantes.
      const req = await createLocalReq({ req: { transactionID: id } }, payload);
      const login = await payload.login({
        collection: 'users',
        data: { email, password },
        overrideAccess: false,
        req,
      });
      if (req.transactionID !== id || typeof login.token !== 'string') throw new SessionDenied();
      const user = await nativeUser(payload, login.token, id);
      if (user?.id !== row.id) throw new SessionDenied();
      if (audit) await auditSession(execute, 'login', user.id);
      return { token: login.token, id: user.id, sid: user._sid };
    });
    // O adapter pode ocultar falhas de commit. Não devolver token não persistido.
    const user = await nativeUser(payload, result.token);
    if (!user || user.id !== result.id || user._sid !== result.sid) throw new SessionDenied();
    if (!(await persistedSession(payload, user))) {
      throw new SessionDenied();
    }
    return { token: result.token };
  });
}

export async function logoutNativeSession(payload, token, audit = false) {
  return serial(payload, async () => {
    const user = await inTransaction(payload, async ({ id, execute }) => {
      const authenticated = await nativeUser(payload, token, id);
      if (!authenticated) throw new SessionDenied();
      const valid = await execute(sql`
        SELECT EXISTS (SELECT 1 FROM public.users_sessions
        WHERE _parent_id = ${authenticated.id} AND id = ${authenticated._sid}
        AND expires_at > clock_timestamp()) AS present
      `);
      if (valid.rows[0]?.present !== true) throw new SessionDenied();
      const options = { user: authenticated, req: { transactionID: id } };
      const req = await createLocalReq(options, payload);
      const collection = payload.collections.users;
      const loggedOut = await logoutOperation({ collection, req });
      if (!loggedOut || req.transactionID !== id) throw new SessionDenied();
      if (audit) await auditSession(execute, 'logout', authenticated.id);
      return { id: authenticated.id, sid: authenticated._sid };
    });
    // Conferir ausência física mesmo se a conta for suspensa após o commit.
    const query =
      'SELECT EXISTS (SELECT 1 FROM public.users_sessions ' +
      'WHERE _parent_id = $1 AND id = $2) AS present';
    const result = await payload.db.pool.query(query, [user.id, user.sid]);
    if (result.rows[0]?.present !== false) throw new SessionDenied();
    return true;
  });
}

// Não é autorização para uma mutação: o resultado pode ficar obsoleto depois da leitura.
export async function inspectNativeSession(payload, token) {
  requireClosed(payload);
  const user = await nativeUser(payload, token);
  if (!user || !(await persistedSession(payload, user))) return null;
  return { id: user.id, role: user.role, assurance: 'password' };
}

// Somente chamadas internas confiáveis da prova CI. O callback não é entrada HTTP.
// O cliente pg confirma o commit; a fila reserva conexão para o JWT nativo.
export async function withNativeSessionLock(payload, token, work) {
  return serial(payload, async () => {
    const client = await payload.db.pool.connect();
    let commitStarted = false;
    let discard = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query("SET LOCAL statement_timeout = '10s'");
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
      if (session.rows.length !== 1) throw new SessionDenied();
      const result = await work(client, session.rows[0]);
      commitStarted = true;
      await client.query('COMMIT');
      return result;
    } catch (error) {
      if (commitStarted) {
        discard = true;
        throw new Error('Resultado do commit de fator não confirmado.');
      }
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
        throw new Error('Rollback de fator não confirmado.');
      }
      throw error;
    } finally {
      client.release(discard);
    }
  });
}
