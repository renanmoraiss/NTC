import { randomUUID } from 'node:crypto';
import { permitsNativeAction, type NativeMfaActor } from './native-access-policy.mts';
import { createNativeTotpServiceCore, type NativeSessionLock, type NativeTotpContext, type NativeTotpProfile } from './native-totp-service.mts';
import { recoveryDigest } from './native-recovery.mts';
import { auditSecurity, type SecurityAction, type SecurityOutcome } from './native-security-events.mts';
import { readMfaSession as readSession, readFactor, type NativeFactor, type NativeLockedSession } from './native-mfa-rows.mts';
import { recordFailure, resetFactorFailures } from './native-factor-writes.mts';
import { replaceRecovery, consumeRecovery, rotateSessionRow, removeMfaSession, touchMfaSession, revokeOtherSessions } from './native-mfa-session-writes.mts';
import type { SessionSqlClient } from './native-session-execution.mts';

export type NativeMfaSigner = (id: number, email: string, sid: string) => {
  tokenExpiration: number;
  sign(expiration: number): Promise<string>;
};
export type NativeMfaToken = { token: string; tokenExpiration: number; sid: string };
export type NativeMfaBatch = NativeMfaToken & { recoveryCodes: string[] };
export type NativeSessionActor = NativeMfaActor & { id: number };
type NativeMfaWork<T> = (client: SessionSqlClient, actor: NativeSessionActor, session: NativeLockedSession) => T | Promise<T>;

async function passwordChallenge(client: SessionSqlClient, session: NativeLockedSession): Promise<boolean> {
  if (!session.fresh) return false;
  const row = await readSession(client, session);
  return row?.mfa_factor === null;
}

// Dependências internas fixadas pelo adaptador, nunca pelo transporte HTTP.
export function createNativeMfaServiceCore(withLock: NativeSessionLock, profile: NativeTotpProfile, prepareSigner: NativeMfaSigner, context: NativeTotpContext) {
  const event = (action: SecurityAction, outcome: SecurityOutcome = 'accepted') =>
    (client: SessionSqlClient, session: NativeLockedSession) =>
      auditSecurity(client, action, outcome, session.id, session.id);

  // Rotacionar SID, não elevar JWT de senha já emitido nem estender a sessão.
  async function rotate(client: SessionSqlClient, session: NativeLockedSession, factor: NativeFactor): Promise<NativeMfaToken> {
    const row = await readSession(client, session);
    if (row?.mfa_factor !== null) throw new Error('Sessão de senha indisponível.');
    const sid = randomUUID();
    await rotateSessionRow(client, session.id, session.sid, sid, factor.factor_id);
    const signer = prepareSigner(session.id, row.email, sid);
    const remaining = Math.floor((row.expires_at.getTime() - Date.now()) / 1000) - 1;
    const tokenExpiration = Math.min(signer.tokenExpiration, remaining);
    if (tokenExpiration < 1) throw new Error('Sessão expirada durante rotação.');
    const token = await signer.sign(tokenExpiration);
    return { token, tokenExpiration, sid };
  }

  async function complete(client: SessionSqlClient, session: NativeLockedSession, factor: NativeFactor, action: SecurityAction): Promise<NativeMfaToken> {
    const result = await rotate(client, session, factor);
    await event(action)(client, session);
    return result;
  }

  async function issueBatch(client: SessionSqlClient, session: NativeLockedSession, factor: NativeFactor, action: SecurityAction): Promise<NativeMfaBatch> {
    const recoveryCodes = await replaceRecovery(client, factor.factor_id);
    const result = await complete(client, session, factor, action);
    return { ...result, recoveryCodes };
  }

  const totp = createNativeTotpServiceCore<NativeMfaBatch, NativeMfaToken>(withLock, profile, context, {
    before: passwordChallenge,
    enroll: event('enroll'),
    denied: event('verify', 'denied'),
    activate: (client, session, factor) => issueBatch(client, session, factor, 'activate'),
    prove: (client, session, factor) => complete(client, session, factor, 'verify'),
  });
  const regenerate = createNativeTotpServiceCore<never, NativeMfaBatch>(withLock, profile, context, {
    before: passwordChallenge,
    prove: async (client, session, factor) => {
      const result = await issueBatch(client, session, factor, 'regenerate');
      // Preservar apenas o novo SID, revogar todas as outras sessões da conta.
      await revokeOtherSessions(client, session.id, result.sid);
      return result;
    },
  });

  async function recover(token: unknown, code: unknown): Promise<false | NativeMfaToken> {
    return withLock(token, async (client, session) => {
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
  async function authorize<T = never>(token: unknown, action: unknown, resource?: unknown, work?: NativeMfaWork<T>): Promise<boolean | T> {
    return withLock(token, async (client, session) => {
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
      const actor: NativeSessionActor = { id: session.id, role: row.role, status: 'active', assurance: 'mfa' };
      if (!permitsNativeAction(actor, action, resource)) {
        await event('authorize', 'denied')(client, session);
        return false;
      }
      await touchMfaSession(client, session.id, session.sid);
      const result = work === undefined ? true : await work(client, actor, session);
      await event('authorize')(client, session);
      return result;
    });
  }

  async function revokeOthers(token: unknown) {
    return authorize(token, 'admin.access', undefined, async (client, actor, session) => {
      const revoked = await revokeOtherSessions(client, actor.id, session.sid);
      await event('revoke-others')(client, session);
      return { revoked };
    });
  }

  return { begin: totp.begin, activate: totp.activate, prove: totp.prove, recover, regenerate: regenerate.prove, authorize, revokeOthers };
}
