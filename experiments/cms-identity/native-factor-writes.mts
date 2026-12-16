import type { NativeFactor, NativeLockedSession } from './native-mfa-rows.mts';
import type { SessionSqlClient, SessionSqlResult } from './native-session-execution.mts';

type WriteClient = Pick<SessionSqlClient, 'query'>;

// Primitivas internas: o chamador conserva autenticação, lock e transação.
export async function recordFailure(client: WriteClient, id: number, factor: NativeFactor): Promise<void> {
  const attempts = factor.state === 'active' && factor.locked_until ? 1 : factor.attempts + 1;
  const lock = factor.state === 'active' && attempts === 5;
  const result = await client.query(
    `UPDATE public.ntc_native_totp SET attempts = $2,
      locked_until = CASE WHEN $3::boolean THEN clock_timestamp() + interval '15 minutes'
        ELSE NULL END WHERE account_id = $1`,
    [id, attempts, lock],
  );
  if (result.rowCount !== 1) throw new Error('Contador de fator não confirmado.');
}

export async function insertPendingFactor(client: WriteClient, session: NativeLockedSession, factorId: string, envelope: string): Promise<SessionSqlResult> {
  const insert = await client.query(
    `INSERT INTO public.ntc_native_totp
      (account_id, factor_id, envelope, state, enrollment_sid, pending_until)
    VALUES ($1, $2, $3, 'pending', $4, clock_timestamp() + interval '5 minutes')
    RETURNING pending_until`,
    [session.id, factorId, envelope, session.sid],
  );
  if (insert.rowCount !== 1) throw new Error('Inscrição não confirmada.');
  return insert;
}

// Validar o retorno antes de disponibilizar a URI de inscrição.
export function pendingExpiration(result: SessionSqlResult): string {
  const row = result.rows[0];
  if (result.rowCount !== 1 || result.rows.length !== 1 || typeof row !== 'object' || row === null || !('pending_until' in row) || !(row.pending_until instanceof Date) || !Number.isFinite(row.pending_until.getTime())) {
    throw new Error('Inscrição não confirmada.');
  }
  return row.pending_until.toISOString();
}

export async function activateFactor(client: WriteClient, session: NativeLockedSession, step: number): Promise<boolean> {
  const result = await client.query(
    `UPDATE public.ntc_native_totp SET state = 'active', last_step = $2,
      enrollment_sid = NULL, pending_until = NULL, attempts = 0
    WHERE account_id = $1 AND state = 'pending' AND enrollment_sid = $3
      AND pending_until > clock_timestamp()`,
    [session.id, step, session.sid],
  );
  return result.rowCount === 1;
}

export async function consumeFactorStep(client: WriteClient, id: number, step: number): Promise<void> {
  const result = await client.query(
    `UPDATE public.ntc_native_totp SET last_step = $2, attempts = 0, locked_until = NULL
    WHERE account_id = $1 AND state = 'active' AND last_step < $2`,
    [id, step],
  );
  if (result.rowCount !== 1) throw new Error('Consumo de passo não confirmado.');
}

export async function resetFactorFailures(client: WriteClient, id: number): Promise<void> {
  const result = await client.query(
    'UPDATE public.ntc_native_totp SET attempts = 0, locked_until = NULL WHERE account_id = $1',
    [id],
  );
  if (result.rowCount !== 1) throw new Error('Recuperação não confirmada.');
}
