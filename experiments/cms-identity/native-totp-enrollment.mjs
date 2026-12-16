import { randomUUID } from 'node:crypto';
import { withNativeSessionLock } from './native-session-transactions.mjs';
import {
  generateNativeTotpSeed,
  openNativeTotpSeed,
  sealNativeTotpSeed,
} from './native-totp-envelope.mts';
import { matchNativeTotpStep, nativeTotpUri } from './native-totp.mjs';

import { readFactor } from './native-mfa-rows.mts';
export { readFactor } from './native-mfa-rows.mts';

import { recordFailure, insertPendingFactor, pendingExpiration, activateFactor, consumeFactorStep } from './native-factor-writes.mts';
export { recordFailure } from './native-factor-writes.mts';

// Configuração de chave confiável do processo de CI, jamais da requisição.
// Sem callbacks internos, a prova conserva o contrato histórico sem elevar assurance.
export function createNativeTotpService(payload, { key, keyId, scope }, completion = {}) {
  const context = (accountId, factorId) => ({ key, keyId, scope, accountId, factorId });

  function match(factor, id, code) {
    const seed = openNativeTotpSeed(factor.envelope, context(id, factor.factor_id));
    try {
      const lastStep = factor.last_step === null ? null : Number(factor.last_step);
      return matchNativeTotpStep(seed, code, Number(factor.epoch), lastStep);
    } finally {
      seed.fill(0);
    }
  }

  async function begin(token) {
    return withNativeSessionLock(payload, token, async (client, session) => {
      if (!session.fresh) return null;
      if (completion.before && !(await completion.before(client, session))) return null;
      const previous = await readFactor(client, session.id);
      if (previous && (previous.state !== 'pending' || previous.pending_valid)) return null;
      if (previous) {
        const remove = 'DELETE FROM public.ntc_native_totp WHERE account_id = $1';
        await client.query(remove, [session.id]);
      }
      const factorId = randomUUID();
      const seed = generateNativeTotpSeed();
      try {
        const envelope = sealNativeTotpSeed(seed, context(session.id, factorId));
        const uri = nativeTotpUri(seed, session.id);
        const insert = await insertPendingFactor(client, session, factorId, envelope);
        if (completion.enroll) await completion.enroll(client, session);
        return { uri, expiresAt: pendingExpiration(insert) };
      } finally {
        seed.fill(0);
      }
    });
  }

  async function activate(token, code) {
    return withNativeSessionLock(payload, token, async (client, session) => {
      if (completion.before && !(await completion.before(client, session))) return false;
      const factor = await readFactor(client, session.id);
      if (
        !session.fresh ||
        factor?.state !== 'pending' ||
        factor.enrollment_sid !== session.sid ||
        !factor.pending_valid ||
        factor.attempts >= 5
      ) {
        return false;
      }
      const step = match(factor, session.id, code);
      if (step === null) {
        await recordFailure(client, session.id, factor);
        if (completion.denied) await completion.denied(client, session);
        return false;
      }
      if (!(await activateFactor(client, session, step))) return false;
      if (completion.activate) return completion.activate(client, session, factor);
      return true;
    });
  }

  async function prove(token, code) {
    return withNativeSessionLock(payload, token, async (client, session) => {
      if (completion.before && !(await completion.before(client, session))) return false;
      const factor = await readFactor(client, session.id);
      if (factor?.state !== 'active' || factor.locked) return false;
      const step = match(factor, session.id, code);
      if (step === null) {
        await recordFailure(client, session.id, factor);
        if (completion.denied) await completion.denied(client, session);
        return false;
      }
      await consumeFactorStep(client, session.id, step);
      if (completion.prove) return completion.prove(client, session, factor);
      return true;
    });
  }

  return { begin, activate, prove };
}
