import { randomUUID } from 'node:crypto';
import type { Payload } from 'payload';
import { withNativeSessionLock } from './native-session-transactions.mts';
import type { Session, SessionClient } from './native-session-transactions.mts';
import {
  generateNativeTotpSeed,
  openNativeTotpSeed,
  sealNativeTotpSeed,
} from './native-totp-envelope.mts';
import type { NativeTotpEnvelopeContext } from './native-totp-envelope.mts';
import { matchNativeTotpStep, nativeTotpUri } from './native-totp.mts';

type SqlStep = string | number | bigint;
type Factor = {
  factor_id: string;
  envelope: string;
  state: 'pending' | 'active';
  enrollment_sid: string | null;
  pending_valid: boolean | null;
  locked: boolean | null;
  locked_until: Date | null;
  epoch: SqlStep;
  last_step: SqlStep | null;
  attempts: number;
};
export type TotpKey = Pick<NativeTotpEnvelopeContext, 'key' | 'keyId' | 'scope'>;
type Enrollment = { uri: string; expiresAt: string };
type SessionHook<Result> = (client: SessionClient, session: Session) => Result | Promise<Result>;
type FactorHook<Result> = (
  client: SessionClient,
  session: Session,
  factor: Factor,
) => Result | Promise<Result>;
type Completion<Activation, Proof> = {
  before?: SessionHook<boolean>;
  enroll?: SessionHook<void>;
  denied?: SessionHook<void>;
  activate?: FactorHook<Activation>;
  prove?: FactorHook<Proof>;
};

const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isDate = (value: unknown): value is Date =>
  value instanceof Date && Number.isFinite(value.getTime());

function isSqlStep(value: unknown): value is SqlStep {
  if (typeof value === 'string' && !/^(0|[1-9][0-9]{0,15})$/.test(value)) return false;
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint')
    return false;
  const step = Number(value);
  return Number.isSafeInteger(step) && step >= 0;
}

function isFactor(value: unknown): value is Factor {
  return (
    isRow(value) &&
    typeof value.factor_id === 'string' &&
    typeof value.envelope === 'string' &&
    (value.state === 'pending' || value.state === 'active') &&
    (value.enrollment_sid === null || typeof value.enrollment_sid === 'string') &&
    (value.pending_valid === null || typeof value.pending_valid === 'boolean') &&
    (value.locked === null || typeof value.locked === 'boolean') &&
    (value.locked_until === null || isDate(value.locked_until)) &&
    isSqlStep(value.epoch) &&
    (value.last_step === null || isSqlStep(value.last_step)) &&
    typeof value.attempts === 'number' &&
    Number.isInteger(value.attempts) &&
    value.attempts >= 0 &&
    value.attempts <= 5
  );
}

export async function readFactor(client: SessionClient, id: number): Promise<Factor | undefined> {
  const result = await client.query(
    `SELECT *, pending_until > clock_timestamp() AS pending_valid,
      locked_until > clock_timestamp() AS locked,
      floor(extract(epoch FROM clock_timestamp()))::bigint AS epoch
    FROM public.ntc_native_totp WHERE account_id = $1 FOR UPDATE`,
    [id],
  );
  if (result.rowCount === 0 && result.rows.length === 0) return undefined;
  const row = result.rows[0];
  if (result.rowCount !== 1 || result.rows.length !== 1 || !isFactor(row)) {
    throw new Error('Fator TOTP persistido incompatível.');
  }
  return row;
}

export async function recordFailure(
  client: SessionClient,
  id: number,
  factor: Factor,
): Promise<void> {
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
export function createNativeTotpService<Activation = never, Proof = never>(
  payload: Payload,
  { key, keyId, scope }: TotpKey,
  completion: Completion<Activation, Proof> = {},
) {
  const context = (accountId: number, factorId: string): NativeTotpEnvelopeContext => ({
    key,
    keyId,
    scope,
    accountId,
    factorId,
  });

  function match(factor: Factor, id: number, code: unknown): number | null {
    const seed = openNativeTotpSeed(factor.envelope, context(id, factor.factor_id));
    try {
      const lastStep = factor.last_step === null ? null : Number(factor.last_step);
      return matchNativeTotpStep(seed, code, Number(factor.epoch), lastStep);
    } finally {
      seed.fill(0);
    }
  }

  async function begin(token: unknown): Promise<Enrollment | null> {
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
        const row = insert.rows[0];
        if (
          insert.rowCount !== 1 ||
          insert.rows.length !== 1 ||
          !isRow(row) ||
          !isDate(row.pending_until)
        ) {
          throw new Error('Inscrição não confirmada.');
        }
        if (completion.enroll) await completion.enroll(client, session);
        return { uri, expiresAt: row.pending_until.toISOString() };
      } finally {
        seed.fill(0);
      }
    });
  }

  async function activate(token: unknown, code: unknown): Promise<boolean | Activation> {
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

  async function prove(token: unknown, code: unknown): Promise<boolean | Proof> {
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
