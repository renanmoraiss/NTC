import { randomUUID } from 'node:crypto';
import { withNativeSessionLock } from './native-session-transactions.mjs';
import {
  generateNativeTotpSeed,
  openNativeTotpSeed,
  sealNativeTotpSeed,
} from './native-totp-envelope.mts';
import { matchNativeTotpStep, nativeTotpUri } from './native-totp.mts';

export async function readFactor(client, id) {
  const result = await client.query(
    `SELECT *, pending_until > clock_timestamp() AS pending_valid,
      locked_until > clock_timestamp() AS locked,
      floor(extract(epoch FROM clock_timestamp()))::bigint AS epoch
    FROM public.ntc_native_totp WHERE account_id = $1 FOR UPDATE`,
    [id],
  );
  return result.rows[0];
}

export async function recordFailure(client, id, factor) {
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
        const insert = await client.query(
          `INSERT INTO public.ntc_native_totp
            (account_id, factor_id, envelope, state, enrollment_sid, pending_until)
          VALUES ($1, $2, $3, 'pending', $4, clock_timestamp() + interval '5 minutes')
          RETURNING pending_until`,
          [session.id, factorId, envelope, session.sid],
        );
        if (insert.rowCount !== 1) throw new Error('Inscrição não confirmada.');
        if (completion.enroll) await completion.enroll(client, session);
        return { uri, expiresAt: insert.rows[0].pending_until.toISOString() };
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
      const result = await client.query(
        `UPDATE public.ntc_native_totp SET state = 'active', last_step = $2,
          enrollment_sid = NULL, pending_until = NULL, attempts = 0
        WHERE account_id = $1 AND state = 'pending' AND enrollment_sid = $3
          AND pending_until > clock_timestamp()`,
        [session.id, step, session.sid],
      );
      if (result.rowCount !== 1) return false;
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
      const result = await client.query(
        `UPDATE public.ntc_native_totp SET last_step = $2, attempts = 0, locked_until = NULL
        WHERE account_id = $1 AND state = 'active' AND last_step < $2`,
        [session.id, step],
      );
      if (result.rowCount !== 1) throw new Error('Consumo de passo não confirmado.');
      if (completion.prove) return completion.prove(client, session, factor);
      return true;
    });
  }

  return { begin, activate, prove };
}
