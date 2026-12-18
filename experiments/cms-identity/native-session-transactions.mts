import { sql } from '@payloadcms/db-postgres';
import type { PostgresAdapter } from '@payloadcms/db-postgres';
import { createLocalReq, executeAuthStrategies, logoutOperation } from 'payload';
import type { Payload } from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import { isNativeRole } from './native-access-policy.mts';
import type { NativeRole } from './native-access-policy.mts';
import { securityEvent } from './native-security-events.mts';

type TransactionId = string | number;
type PostgresTransaction = PostgresAdapter['sessions'][string]['db'];
type QueryResult = { rows: unknown[]; rowCount: number | null };
type Execute = (statement: ReturnType<typeof sql>) => Promise<QueryResult>;
type SessionTransaction = { id: TransactionId; execute: Execute };
export type SessionClient = {
  query(
    sql: string,
    values?: (string | number | boolean | null | Date | Buffer | number[])[],
  ): Promise<QueryResult>;
  release(discard: boolean): void;
};
export type Session = { id: number; sid: string; fresh: boolean | null };
type StrategyUser = Awaited<ReturnType<typeof executeAuthStrategies>>['user'];
type NativeSessionUser = NonNullable<StrategyUser> & { id: number; role: NativeRole; _sid: string };

const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function hasTransactionExecutor(value: unknown): value is PostgresTransaction {
  return (
    value !== null &&
    typeof value === 'object' &&
    'execute' in value &&
    typeof value.execute === 'function'
  );
}

// Limitar a uma transação de sessão por instância: o contador de falhas nativo
// usa outra conexão fora da transação. O lock PostgreSQL coordena instâncias.
const queues = new WeakMap<Payload, Promise<unknown>>();

export class SessionDenied extends Error {
  constructor() {
    super('Sessão recusada.');
    this.name = 'SessionDenied';
  }
}

function requireClosed(payload: Payload): void {
  const { connectionString } = readProbeEnvironment();
  const users = payload.collections.users?.config;
  const max = payload.db.poolOptions?.max;
  if (
    !isPersistenceFixtureAllowed() ||
    payload.db.poolOptions?.connectionString !== connectionString ||
    typeof max !== 'number' ||
    max < 2 ||
    !Number.isInteger(max) ||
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

async function serial<T>(payload: Payload, work: () => Promise<T>): Promise<T> {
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

async function inTransaction<T>(
  payload: Payload,
  work: (tx: SessionTransaction) => Promise<T>,
): Promise<T> {
  const db = payload.db;
  const id = await db.beginTransaction({ isolationLevel: 'read committed' });
  if (!id) throw new Error('Transação de sessão indisponível.');
  try {
    const tx = db.sessions?.[id]?.db;
    if (!hasTransactionExecutor(tx)) throw new Error('Transação de sessão ausente.');
    const execute: Execute = async (statement) => {
      if (db.sessions?.[id]?.db !== tx) throw new Error('Transação de sessão encerrada.');
      const result = await db.execute({ db: tx, sql: statement });
      if (!('rowCount' in result)) throw new Error('Resultado PostgreSQL incompatível.');
      return result;
    };
    await execute(sql`SET LOCAL lock_timeout = '5s'`);
    await execute(sql`SET LOCAL statement_timeout = '10s'`);
    const marker = await execute(sql`
      SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE
    `);
    const markerRow = marker.rows[0];
    if (marker.rows.length !== 1 || !isRow(markerRow) || markerRow.consumed !== true)
      throw new SessionDenied();
    const result = await work({ id, execute });
    if (db.sessions?.[id]?.db !== tx) throw new Error('Transação de sessão alterada.');
    await db.commitTransaction(id);
    return result;
  } catch (error) {
    await db.rollbackTransaction(id);
    throw error;
  }
}

function isNativeSessionUser(user: StrategyUser): user is NativeSessionUser {
  return (
    user?.collection === 'users' &&
    user.status === 'active' &&
    user._verified === true &&
    typeof user.id === 'number' &&
    Number.isSafeInteger(user.id) &&
    isNativeRole(user.role) &&
    typeof user._sid === 'string'
  );
}

async function nativeUser(
  payload: Payload,
  token: unknown,
  transactionID?: TransactionId,
): Promise<NativeSessionUser | null> {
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
  return isNativeSessionUser(user) ? user : null;
}

async function persistedSession(payload: Payload, user: NativeSessionUser): Promise<boolean> {
  const result: QueryResult = await payload.db.pool.query(
    'SELECT EXISTS (SELECT 1 FROM public.users_sessions s JOIN public.users u ' +
      'ON u.id = s._parent_id WHERE u.id = $1 AND s.id = $2 AND s.expires_at > now() ' +
      "AND u.status = 'active' AND u._verified IS TRUE) AS present",
    [user.id, user._sid],
  );
  const row = result.rows[0];
  return isRow(row) && row.present === true;
}

async function auditSession(
  execute: Execute,
  action: 'login' | 'logout',
  id: number,
): Promise<void> {
  const [eventId, name, outcome, actor, target] = securityEvent(action, 'accepted', id, id);
  const result = await execute(sql`
    INSERT INTO ntc_security.events(id, action, outcome, actor_id, target_id)
    VALUES (${eventId}, ${name}, ${outcome}, ${actor}, ${target})
  `);
  if (result.rowCount !== 1) throw new Error('Auditoria de sessão não confirmada.');
}

// A prova não recebe req, contexto, overrideAccess, papel ou assurance do chamador.
export async function loginNativeSession(
  payload: Payload,
  input: unknown,
  audit = false,
): Promise<{ token: string }> {
  if (
    !isRow(input) ||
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
      if (!isRow(row) || row.status !== 'active' || row._verified !== true)
        throw new SessionDenied();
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
      if (!user || user.id !== row.id) throw new SessionDenied();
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

export async function logoutNativeSession(
  payload: Payload,
  token: unknown,
  audit = false,
): Promise<true> {
  return serial<true>(payload, async () => {
    const user = await inTransaction(payload, async ({ id, execute }) => {
      const authenticated = await nativeUser(payload, token, id);
      if (!authenticated) throw new SessionDenied();
      const valid = await execute(sql`
        SELECT EXISTS (SELECT 1 FROM public.users_sessions
        WHERE _parent_id = ${authenticated.id} AND id = ${authenticated._sid}
        AND expires_at > clock_timestamp()) AS present
      `);
      const row = valid.rows[0];
      if (!isRow(row) || row.present !== true) throw new SessionDenied();
      const options = { user: authenticated, req: { transactionID: id } };
      const req = await createLocalReq(options, payload);
      const collection = payload.collections.users;
      if (!collection) throw new SessionDenied();
      const loggedOut = await logoutOperation({ collection, req });
      if (!loggedOut || req.transactionID !== id) throw new SessionDenied();
      if (audit) await auditSession(execute, 'logout', authenticated.id);
      return { id: authenticated.id, sid: authenticated._sid };
    });
    // Conferir ausência física mesmo se a conta for suspensa após o commit.
    const query =
      'SELECT EXISTS (SELECT 1 FROM public.users_sessions ' +
      'WHERE _parent_id = $1 AND id = $2) AS present';
    const result: QueryResult = await payload.db.pool.query(query, [user.id, user.sid]);
    const row = result.rows[0];
    if (!isRow(row) || row.present !== false) throw new SessionDenied();
    return true;
  });
}

// Não é autorização para uma mutação: o resultado pode ficar obsoleto depois da leitura.
export async function inspectNativeSession(
  payload: Payload,
  token: unknown,
): Promise<{ id: number; role: NativeRole; assurance: 'password' } | null> {
  requireClosed(payload);
  const user = await nativeUser(payload, token);
  if (!user || !(await persistedSession(payload, user))) return null;
  return { id: user.id, role: user.role, assurance: 'password' };
}

// Somente chamadas internas confiáveis da prova CI. O callback não é entrada HTTP.
// O cliente pg confirma o commit; a fila reserva conexão para o JWT nativo.
export async function withNativeSessionLock<T>(
  payload: Payload,
  token: unknown,
  work: (client: SessionClient, session: Session) => Promise<T>,
): Promise<T> {
  return serial(payload, async () => {
    const client: SessionClient = await payload.db.pool.connect();
    let commitStarted = false;
    let discard = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query("SET LOCAL statement_timeout = '10s'");
      const identity = await client.query(
        "SELECT current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc' AS allowed",
      );
      const identityRow = identity.rows[0];
      if (!isRow(identityRow) || identityRow.allowed !== true) throw new SessionDenied();
      const marker = await client.query(
        'SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE',
      );
      const markerRow = marker.rows[0];
      if (marker.rows.length !== 1 || !isRow(markerRow) || markerRow.consumed !== true)
        throw new SessionDenied();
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
      const row = session.rows[0];
      if (
        session.rows.length !== 1 ||
        !isRow(row) ||
        row.id !== user.id ||
        row.sid !== user._sid ||
        (row.fresh !== null && typeof row.fresh !== 'boolean')
      )
        throw new SessionDenied();
      const result = await work(client, { id: row.id, sid: row.sid, fresh: row.fresh });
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
