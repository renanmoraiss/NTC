import { randomUUID } from 'node:crypto';
import { getFieldsToSign, jwtSign } from 'payload';
import type { Payload } from 'payload';
import { isNativeRole, permitsNativeAction } from './native-access-policy.mts';
import type { NativeAction, NativeMfaActor, NativeRole } from './native-access-policy.mts';
import { withNativeSessionLock } from './native-session-transactions.mts';
import type { Session, SessionClient } from './native-session-transactions.mts';
import { createNativeTotpService, readFactor, recordFailure } from './native-totp-enrollment.mts';
import type { TotpKey } from './native-totp-enrollment.mts';
import { generateRecoveryBatch, recoveryDigest } from './native-recovery.mts';
import { auditSecurity } from './native-security-events.mts';
import type { NativeSecurityAction, NativeSecurityOutcome } from './native-security-events.mts';

type SessionRow = {
  email: string;
  role: NativeRole;
  mfa_factor: string | null;
  expires_at: Date;
  recent: boolean | null;
};
type FactorRef = { factor_id: string };
type Rotation = { token: string; tokenExpiration: number; sid: string };
type RecoveryRotation = Rotation & { recoveryCodes: string[] };
type Actor = NativeMfaActor & { id: number };
type AuthorizedWork<Result> = (
  client: SessionClient,
  actor: Actor,
  session: Session,
) => Result | Promise<Result>;

function isSessionRow(value: unknown): value is SessionRow {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'email' in value &&
    typeof value.email === 'string' &&
    'role' in value &&
    isNativeRole(value.role) &&
    'mfa_factor' in value &&
    (value.mfa_factor === null || typeof value.mfa_factor === 'string') &&
    'expires_at' in value &&
    value.expires_at instanceof Date &&
    Number.isFinite(value.expires_at.getTime()) &&
    'recent' in value &&
    (value.recent === null || typeof value.recent === 'boolean')
  );
}

async function readSession(
  client: SessionClient,
  session: Session,
): Promise<SessionRow | undefined> {
  const result = await client.query(
    `SELECT u.email, u.role, s.mfa_factor, s.expires_at,
      s.mfa_seen > clock_timestamp() - interval '30 minutes'
        AND s.mfa_seen <= clock_timestamp() AS recent
    FROM public.users u JOIN public.users_sessions s ON s._parent_id = u.id
    WHERE u.id = $1 AND s.id = $2 AND s.expires_at > clock_timestamp()`,
    [session.id, session.sid],
  );
  if (result.rowCount === 0 && result.rows.length === 0) return undefined;
  const row = result.rows[0];
  if (result.rowCount !== 1 || result.rows.length !== 1 || !isSessionRow(row)) {
    throw new Error('Sessão MFA persistida incompatível.');
  }
  return row;
}

async function passwordChallenge(client: SessionClient, session: Session): Promise<boolean> {
  if (!session.fresh) return false;
  const row = await readSession(client, session);
  return row?.mfa_factor === null;
}

async function replaceRecovery(client: SessionClient, factorId: string): Promise<string[]> {
  const batch = generateRecoveryBatch(factorId);
  await client.query('DELETE FROM public.ntc_native_recovery WHERE factor_id = $1', [factorId]);
  for (const { digest } of batch) {
    const query = 'INSERT INTO public.ntc_native_recovery(factor_id, digest) VALUES ($1, $2)';
    await client.query(query, [factorId, digest]);
  }
  return batch.map(({ code }) => code);
}

// Rotacionar SID, não elevar JWT de senha já emitido. Não estender a sessão.
async function rotate(
  payload: Payload,
  client: SessionClient,
  session: Session,
  factor: FactorRef,
): Promise<Rotation> {
  const row = await readSession(client, session);
  if (row?.mfa_factor !== null) throw new Error('Sessão de senha indisponível.');
  const sid = randomUUID();
  const updated = await client.query(
    `UPDATE public.users_sessions SET id = $3, mfa_factor = $4, mfa_seen = clock_timestamp()
    WHERE _parent_id = $1 AND id = $2 AND mfa_factor IS NULL
      AND expires_at > clock_timestamp()
      AND created_at > clock_timestamp() - interval '5 minutes' RETURNING expires_at`,
    [session.id, session.sid, sid, factor.factor_id],
  );
  if (updated.rowCount !== 1) throw new Error('Rotação de sessão não confirmada.');
  const collectionConfig = payload.collections.users?.config;
  const configuredExpiration = collectionConfig?.auth?.tokenExpiration;
  if (
    !collectionConfig ||
    typeof configuredExpiration !== 'number' ||
    !Number.isSafeInteger(configuredExpiration) ||
    configuredExpiration < 1
  ) {
    throw new Error('Configuração de sessão incompatível.');
  }
  const email = row.email;
  const user = { id: session.id, email, collection: 'users' };
  const fieldsToSign = getFieldsToSign({ collectionConfig, email, user, sid });
  const remaining = Math.floor((row.expires_at.getTime() - Date.now()) / 1000) - 1;
  const tokenExpiration = Math.min(configuredExpiration, remaining);
  if (tokenExpiration < 1) throw new Error('Sessão expirada durante rotação.');
  const signed = await jwtSign({ fieldsToSign, secret: payload.secret, tokenExpiration });
  return { token: signed.token, tokenExpiration, sid };
}

// Serviço interno da prova CI; chave confiável e callbacks não vêm do transporte.
export function createNativeMfaService(payload: Payload, context: TotpKey) {
  const event =
    (action: NativeSecurityAction, outcome: NativeSecurityOutcome = 'accepted') =>
    (client: SessionClient, session: Session) =>
      auditSecurity(client, action, outcome, session.id, session.id);

  async function complete(
    client: SessionClient,
    session: Session,
    factor: FactorRef,
    action: NativeSecurityAction,
  ): Promise<Rotation> {
    const result = await rotate(payload, client, session, factor);
    await event(action)(client, session);
    return result;
  }

  async function issueBatch(
    client: SessionClient,
    session: Session,
    factor: FactorRef,
    action: NativeSecurityAction,
  ): Promise<RecoveryRotation> {
    const recoveryCodes = await replaceRecovery(client, factor.factor_id);
    const result = await complete(client, session, factor, action);
    return { ...result, recoveryCodes };
  }

  const totp = createNativeTotpService(payload, context, {
    before: passwordChallenge,
    enroll: event('enroll'),
    denied: event('verify', 'denied'),
    activate: (client, session, factor) => issueBatch(client, session, factor, 'activate'),
    prove: (client, session, factor) => complete(client, session, factor, 'verify'),
  });
  const regenerate = createNativeTotpService(payload, context, {
    before: passwordChallenge,
    prove: async (client, session, factor) => {
      const result = await issueBatch(client, session, factor, 'regenerate');
      const query = 'DELETE FROM public.users_sessions WHERE _parent_id = $1 AND id <> $2';
      // Preservar apenas o novo SID, revogar todas as outras sessões da conta.
      await client.query(query, [session.id, result.sid]);
      return result;
    },
  });

  async function recover(token: unknown, code: unknown): Promise<Rotation | false> {
    return withNativeSessionLock(payload, token, async (client, session) => {
      if (!(await passwordChallenge(client, session))) return false;
      const factor = await readFactor(client, session.id);
      if (factor?.state !== 'active' || factor.locked) return false;
      const digest = recoveryDigest(factor.factor_id, code);
      if (!digest) {
        await recordFailure(client, session.id, factor);
        await event('recover', 'denied')(client, session);
        return false;
      }
      const query = 'DELETE FROM public.ntc_native_recovery WHERE factor_id = $1 AND digest = $2';
      const consumed = await client.query(query, [factor.factor_id, digest]);
      if (consumed.rowCount !== 1) {
        await recordFailure(client, session.id, factor);
        await event('recover', 'denied')(client, session);
        return false;
      }
      const reset = await client.query(
        'UPDATE public.ntc_native_totp SET attempts = 0, locked_until = NULL WHERE account_id = $1',
        [session.id],
      );
      if (reset.rowCount !== 1) throw new Error('Recuperação não confirmada.');
      return complete(client, session, factor, 'recover');
    });
  }

  // Ação e recurso são definidos pelo servidor; o efeito ocorre sob o mesmo lock.
  function authorize(token: unknown, action: NativeAction, resource?: unknown): Promise<boolean>;
  function authorize<T>(
    token: unknown,
    action: NativeAction,
    resource: unknown,
    work: AuthorizedWork<T>,
  ): Promise<T | false>;
  async function authorize<T>(
    token: unknown,
    action: NativeAction,
    resource?: unknown,
    work?: AuthorizedWork<T>,
  ): Promise<T | boolean> {
    return withNativeSessionLock(payload, token, async (client, session) => {
      const row = await readSession(client, session);
      const factor = await readFactor(client, session.id);
      if (!row?.mfa_factor || factor?.state !== 'active' || row.mfa_factor !== factor.factor_id) {
        await event('authorize', 'denied')(client, session);
        return false;
      }
      if (row.recent !== true) {
        const remove = 'DELETE FROM public.users_sessions WHERE _parent_id = $1 AND id = $2';
        await client.query(remove, [session.id, session.sid]);
        await event('authorize', 'denied')(client, session);
        return false;
      }
      const actor: Actor = { id: session.id, role: row.role, status: 'active', assurance: 'mfa' };
      if (!permitsNativeAction(actor, action, resource)) {
        await event('authorize', 'denied')(client, session);
        return false;
      }
      const update =
        'UPDATE public.users_sessions SET mfa_seen = clock_timestamp() WHERE _parent_id = $1 AND id = $2';
      const updated = await client.query(update, [session.id, session.sid]);
      if (updated.rowCount !== 1) throw new Error('Atividade de sessão não confirmada.');
      const result = work === undefined ? true : await work(client, actor, session);
      await event('authorize')(client, session);
      return result;
    });
  }

  async function revokeOthers(token: unknown): Promise<{ revoked: number | null } | false> {
    return authorize(token, 'admin.access', undefined, async (client, actor, session) => {
      const query = 'DELETE FROM public.users_sessions WHERE _parent_id = $1 AND id <> $2';
      const result = await client.query(query, [actor.id, session.sid]);
      await event('revoke-others')(client, session);
      return { revoked: result.rowCount };
    });
  }

  return {
    begin: totp.begin,
    activate: totp.activate,
    prove: totp.prove,
    recover,
    regenerate: regenerate.prove,
    authorize,
    revokeOthers,
  };
}
