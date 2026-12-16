import { generateRecoveryBatch } from './native-recovery.mts';
import type { SessionSqlClient } from './native-session-execution.mts';

type WriteClient = Pick<SessionSqlClient, 'query'>;

// Somente operações internas sob o lock e a transação do chamador.
export async function replaceRecovery(client: WriteClient, factorId: string): Promise<string[]> {
  const batch = generateRecoveryBatch(factorId);
  await client.query('DELETE FROM public.ntc_native_recovery WHERE factor_id = $1', [factorId]);
  for (const { digest } of batch) {
    const query = 'INSERT INTO public.ntc_native_recovery(factor_id, digest) VALUES ($1, $2)';
    await client.query(query, [factorId, digest]);
  }
  return batch.map(({ code }) => code);
}

export async function consumeRecovery(client: WriteClient, factorId: string, digest: string): Promise<boolean> {
  const query = 'DELETE FROM public.ntc_native_recovery WHERE factor_id = $1 AND digest = $2';
  const consumed = await client.query(query, [factorId, digest]);
  return consumed.rowCount === 1;
}

// Não estender expires_at nem emitir JWT aqui; o serviço mantém essas responsabilidades.
export async function rotateSessionRow(client: WriteClient, accountId: number, previousSid: string, sid: string, factorId: string): Promise<void> {
  const updated = await client.query(
    `UPDATE public.users_sessions SET id = $3, mfa_factor = $4, mfa_seen = clock_timestamp()
    WHERE _parent_id = $1 AND id = $2 AND mfa_factor IS NULL
      AND expires_at > clock_timestamp()
      AND created_at > clock_timestamp() - interval '5 minutes' RETURNING expires_at`,
    [accountId, previousSid, sid, factorId],
  );
  if (updated.rowCount !== 1) throw new Error('Rotação de sessão não confirmada.');
}

export async function removeMfaSession(client: WriteClient, accountId: number, sid: string): Promise<void> {
  const remove = 'DELETE FROM public.users_sessions WHERE _parent_id = $1 AND id = $2';
  await client.query(remove, [accountId, sid]);
}

export async function touchMfaSession(client: WriteClient, accountId: number, sid: string): Promise<void> {
  const update =
    'UPDATE public.users_sessions SET mfa_seen = clock_timestamp() WHERE _parent_id = $1 AND id = $2';
  const updated = await client.query(update, [accountId, sid]);
  if (updated.rowCount !== 1) throw new Error('Atividade de sessão não confirmada.');
}

export async function revokeOtherSessions(client: WriteClient, accountId: number, sid: string): Promise<number | null> {
  const query = 'DELETE FROM public.users_sessions WHERE _parent_id = $1 AND id <> $2';
  const result = await client.query(query, [accountId, sid]);
  return result.rowCount;
}
