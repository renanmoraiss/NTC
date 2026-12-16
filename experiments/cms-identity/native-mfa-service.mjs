import { randomUUID } from 'node:crypto';
import { getFieldsToSign, jwtSign } from 'payload';
import { permitsNativeAction } from './native-identity-boundary.mts';
import { withNativeSessionLock } from './native-session-transactions.mjs';
import { createNativeTotpService, readFactor, recordFailure } from './native-totp-enrollment.mjs';
import { recoveryDigest } from './native-recovery.mts';
import { auditSecurity } from './native-security-events.mts';

import { readMfaSession as readSession } from './native-mfa-rows.mts';
import { resetFactorFailures } from './native-factor-writes.mts';
import { replaceRecovery, consumeRecovery, rotateSessionRow, removeMfaSession, touchMfaSession, revokeOtherSessions } from './native-mfa-session-writes.mts';

async function passwordChallenge(client, session) {
  if (!session.fresh) return false;
  const row = await readSession(client, session);
  return row?.mfa_factor === null;
}

// Rotacionar SID, não elevar JWT de senha já emitido. Não estender a sessão.
async function rotate(payload, client, session, factor) {
  const row = await readSession(client, session);
  if (row?.mfa_factor !== null) throw new Error('Sessão de senha indisponível.');
  const sid = randomUUID();
  await rotateSessionRow(client, session.id, session.sid, sid, factor.factor_id);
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
      // Preservar apenas o novo SID, revogar todas as outras sessões da conta.
      await revokeOtherSessions(client, session.id, result.sid);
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
      if (!(await consumeRecovery(client, factor.factor_id, digest))) {
        await recordFailure(client, session.id, factor);
        await event('recover', 'denied')(client, session);
        return false;
      }
      await resetFactorFailures(client, session.id);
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
        await removeMfaSession(client, session.id, session.sid);
        await event('authorize', 'denied')(client, session);
        return false;
      }
      const actor = { id: session.id, role: row.role, status: 'active', assurance: 'mfa' };
      if (!permitsNativeAction(actor, action, resource)) {
        await event('authorize', 'denied')(client, session);
        return false;
      }
      await touchMfaSession(client, session.id, session.sid);
      const result = await work(client, actor, session);
      await event('authorize')(client, session);
      return result;
    });
  }

  async function revokeOthers(token) {
    return authorize(token, 'admin.access', undefined, async (client, actor, session) => {
      const revoked = await revokeOtherSessions(client, actor.id, session.sid);
      await event('revoke-others')(client, session);
      return { revoked };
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
