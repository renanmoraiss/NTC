import { readLockedSession, type NativeLockedSession } from './native-mfa-rows.mts';
import { runNativeSessionTransaction, type SessionSqlClient, type SessionSqlPool } from './native-session-execution.mts';
import { SessionDenied, type AuthenticatedUser } from './native-session-service.mts';

function flag(value: unknown, key: string): boolean {
  return typeof value === 'object' && value !== null && Reflect.get(value, key) === true;
}

// Interno: o adaptador valida a fixture e serializa antes de chamar.
// A autenticação nativa permanece obrigatória dentro da transação e do lock singleton.
export async function runNativeLockedSession<T>(
  pool: SessionSqlPool,
  authenticate: (token: unknown) => Promise<AuthenticatedUser | null>,
  token: unknown,
  work: (client: SessionSqlClient, session: NativeLockedSession) => Promise<T>,
): Promise<T> {
  return runNativeSessionTransaction(pool, async (client) => {
    const identity = await client.query(
      "SELECT current_database() = 'ntc_cms_poc' AND current_user = 'ntc_cms_poc' AS allowed",
    );
    if (!flag(identity.rows[0], 'allowed')) throw new SessionDenied();
    const marker = await client.query(
      'SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE',
    );
    if (marker.rows.length !== 1 || !flag(marker.rows[0], 'consumed')) throw new SessionDenied();
    const user = await authenticate(token);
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
  });
}
