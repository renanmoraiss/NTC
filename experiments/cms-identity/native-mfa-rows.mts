// Linhas PostgreSQL externas: não comprovam autenticação nem substituem o lock.
export type NativeLockedSession = { id: number; sid: string; fresh: boolean };
export type NativeMfaSession = {
  email: string;
  role: 'administrator' | 'editor' | 'author';
  mfa_factor: string | null;
  expires_at: Date;
  recent: boolean | null;
};
export type NativeFactor = {
  account_id: number;
  factor_id: string;
  envelope: string;
  attempts: number;
  epoch: string | number;
} & (
  | { state: 'pending'; enrollment_sid: string; pending_until: Date; last_step: null; locked_until: null; pending_valid: boolean; locked: null }
  | { state: 'active'; enrollment_sid: null; pending_until: null; last_step: string | number; locked_until: Date | null; pending_valid: null; locked: boolean | null }
);
type QueryResult = { rows: unknown[]; rowCount: number | null };
export type NativeMfaReadClient = { query(sql: string, params: (string | number)[]): Promise<QueryResult> };
const row = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const id = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const date = (value: unknown): value is Date => value instanceof Date && Number.isFinite(value.getTime());
const integer = (value: unknown): value is string | number =>
  (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ||
  (typeof value === 'string' && /^[0-9]+$/.test(value) && Number.isSafeInteger(Number(value)));
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
function single(result: QueryResult): unknown {
  if (result.rowCount === 0 && result.rows.length === 0) return undefined;
  if (result.rowCount !== 1 || result.rows.length !== 1) throw new Error('Leitura de identidade inconsistente.');
  return result.rows[0];
}
export function readLockedSession(result: QueryResult, accountId: unknown, sid: unknown): NativeLockedSession | null {
  const value = single(result);
  if (value === undefined && result.rowCount === 0) return null;
  if (!row(value) || !id(value.id) || value.id !== accountId || !text(value.sid) || value.sid !== sid || typeof value.fresh !== 'boolean') {
    throw new Error('Sessão persistida inválida.');
  }
  return { id: value.id, sid: value.sid, fresh: value.fresh };
}
export async function readFactor(client: NativeMfaReadClient, accountId: number): Promise<NativeFactor | undefined> {
  const result = await client.query(
    `SELECT *, pending_until > clock_timestamp() AS pending_valid,
      locked_until > clock_timestamp() AS locked,
      floor(extract(epoch FROM clock_timestamp()))::bigint AS epoch
    FROM public.ntc_native_totp WHERE account_id = $1 FOR UPDATE`,
    [accountId],
  );
  const value = single(result);
  if (value === undefined && result.rowCount === 0) return undefined;
  if (!row(value) || !id(value.account_id) || value.account_id !== accountId || !text(value.factor_id) || !text(value.envelope) ||
      typeof value.attempts !== 'number' || !Number.isInteger(value.attempts) || value.attempts < 0 || value.attempts > 5 || !integer(value.epoch)) {
    throw new Error('Fator persistido inválido.');
  }
  const base = { account_id: value.account_id, factor_id: value.factor_id, envelope: value.envelope, attempts: value.attempts, epoch: value.epoch };
  if (value.state === 'pending' && text(value.enrollment_sid) && date(value.pending_until) && value.last_step === null && value.locked_until === null && typeof value.pending_valid === 'boolean' && value.locked === null) {
    return { ...base, state: 'pending', enrollment_sid: value.enrollment_sid, pending_until: value.pending_until, last_step: null, locked_until: null, pending_valid: value.pending_valid, locked: null };
  }
  if (value.state === 'active' && value.enrollment_sid === null && value.pending_until === null && integer(value.last_step) && value.pending_valid === null &&
      ((value.attempts === 5 && date(value.locked_until) && typeof value.locked === 'boolean') || (value.attempts < 5 && value.locked_until === null && value.locked === null))) {
    return { ...base, state: 'active', enrollment_sid: null, pending_until: null, last_step: value.last_step, locked_until: value.locked_until, pending_valid: null, locked: value.locked };
  }
  throw new Error('Fator persistido inválido.');
}
export async function readMfaSession(client: NativeMfaReadClient, session: NativeLockedSession): Promise<NativeMfaSession | undefined> {
  const result = await client.query(
    `SELECT u.email, u.role, s.mfa_factor, s.expires_at,
      s.mfa_seen > clock_timestamp() - interval '30 minutes'
        AND s.mfa_seen <= clock_timestamp() AS recent
    FROM public.users u JOIN public.users_sessions s ON s._parent_id = u.id
    WHERE u.id = $1 AND s.id = $2 AND s.expires_at > clock_timestamp()`,
    [session.id, session.sid],
  );
  const value = single(result);
  if (value === undefined && result.rowCount === 0) return undefined;
  if (!row(value) || !text(value.email) || (value.role !== 'administrator' && value.role !== 'editor' && value.role !== 'author') ||
      !date(value.expires_at) || !((value.mfa_factor === null && value.recent === null) || (text(value.mfa_factor) && typeof value.recent === 'boolean'))) {
    throw new Error('Sessão MFA persistida inválida.');
  }
  return { email: value.email, role: value.role, mfa_factor: value.mfa_factor, expires_at: value.expires_at, recent: value.recent };
}
