import { randomUUID } from 'node:crypto';
import { getFieldsToSign, jwtSign } from 'payload';
import { permitsNativeAction } from './native-identity-boundary.mts';
import { withNativeSessionLock } from './native-session-transactions.mjs';
import { createNativeTotpService, readFactor, recordFailure } from './native-totp-enrollment.mjs';
import { generateRecoveryBatch, recoveryDigest } from './native-recovery.mts';
import { auditSecurity } from './native-security-events.mts';

async function readSession(client, session) {
  const result = await client.query(
    `SELECT u.email, u.role, s.mfa_factor, s.expires_at,
      s.mfa_seen > clock_timestamp() - interval '30 minutes'
        AND s.mfa_seen <= clock_timestamp() AS recent
    FROM public.users u JOIN public.users_sessions s ON s._parent_id = u.id
    WHERE u.id = $1 AND s.id = $2 AND s.expires_at > clock_timestamp()`,
    [session.id, session.sid],
  );
  return result.rows[0];
}

async function passwordChallenge(client, session) {
  if (!session.fresh) return false;
  const row = await readSession(client, session);
  return row?.mfa_factor === null;
}

async function replaceRecovery(client, factorId) {
  const batch = generateRecoveryBatch(factorId);
  await client.query('DELETE FROM public.ntc_native_recovery WHERE factor_id = $1', [factorId]);
  for (const { digest } of batch) {
    const query = 'INSERT INTO public.ntc_native_recovery(factor_id, digest) VALUES ($1, $2)';
    await client.query(query, [factorId, digest]);
  }
  return batch.map(({ code }) => code);
}

// Rotacionar SID, não elevar JWT de senha já emitido. Não estender a sessão.
async function rotate(payload, client, session, factor) {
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
  const collectionConfig = payload.collections.users.config;
  const email = row.email;
  const user = { id: session.id, email, collection: 'users' };
  const fieldsToSign = getFieldsToSign({ collectionConfig, email, user, sid });
  const remaining = Math.floor((row.expires_at.getTime() - Date.now()) / 1000) - 1;
  const tokenExpiration = Math.min(collectionConfig.auth.tokenExpiration, remaining);
  if (tokenExpiration < 1) throw new Error('Sessão expirada durante rotação.');
  const signed = await jwtSign({ fieldsToSign, secret: payload.secret, tokenExpiration });
  return { token: signed.token, tokenExpiration, sid };
}

// Serviço interno da prova CI; chave confiável e callbacks não vêm do transporte.
export function createNativeMfaService(payload, context) {
  const event =
    (action, outcome = 'accepted') =>
    (client, session) =>
      auditSecurity(client, action, outcome, session.id, session.id);

  async function complete(client, session, factor, action) {
    const result = await rotate(payload, client, session, factor);
    await event(action)(client, session);
    return result;
  }

  async function issueBatch(client, session, factor, action) {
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

  async function recover(token, code) {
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
  async function authorize(token, action, resource, work = () => true) {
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
      const actor = { id: session.id, role: row.role, status: 'active', assurance: 'mfa' };
      if (!permitsNativeAction(actor, action, resource)) {
        await event('authorize', 'denied')(client, session);
        return false;
      }
      const update =
        'UPDATE public.users_sessions SET mfa_seen = clock_timestamp() WHERE _parent_id = $1 AND id = $2';
      const updated = await client.query(update, [session.id, session.sid]);
      if (updated.rowCount !== 1) throw new Error('Atividade de sessão não confirmada.');
      const result = await work(client, actor, session);
      await event('authorize')(client, session);
      return result;
    });
  }

  async function revokeOthers(token) {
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
