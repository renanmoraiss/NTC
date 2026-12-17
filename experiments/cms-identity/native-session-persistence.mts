import { securityEvent, type SecurityEvent } from './native-security-events.mts';

type PresenceResult = { rows: readonly unknown[] };
type SessionQuery = (sql: string, values: [number, string]) => Promise<PresenceResult>;
type SessionIdentity = { id: number; _sid: string };

// Missing or non-boolean evidence confirms neither presence nor absence.
export function confirmsSessionPresence(result: PresenceResult, expected: boolean): boolean {
  const row = result.rows[0];
  return typeof row === 'object' && row !== null && 'present' in row && row.present === expected;
}

export async function readPersistedNativeSession(
  query: SessionQuery,
  user: SessionIdentity,
): Promise<boolean> {
  const result = await query(
    'SELECT EXISTS (SELECT 1 FROM public.users_sessions s JOIN public.users u ' +
      'ON u.id = s._parent_id WHERE u.id = $1 AND s.id = $2 AND s.expires_at > now() ' +
      "AND u.status = 'active' AND u._verified IS TRUE) AS present",
    [user.id, user._sid],
  );
  return confirmsSessionPresence(result, true);
}

export async function confirmNativeSessionAbsent(
  query: SessionQuery,
  id: number,
  sid: string,
): Promise<boolean> {
  const result = await query(
    'SELECT EXISTS (SELECT 1 FROM public.users_sessions ' +
      'WHERE _parent_id = $1 AND id = $2) AS present',
    [id, sid],
  );
  return confirmsSessionPresence(result, false);
}

// The trusted adapter executes the event within the existing transaction.
export async function auditNativeSession(
  insert: (event: SecurityEvent) => Promise<{ rowCount: number | null }>,
  action: 'login' | 'logout',
  id: number,
): Promise<void> {
  const result = await insert(securityEvent(action, 'accepted', id, id));
  if (result.rowCount !== 1) throw new Error('Auditoria de sessão não confirmada.');
}
