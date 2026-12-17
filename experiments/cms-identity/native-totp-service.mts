import { randomUUID } from 'node:crypto';
import { openNativeTotpSeed, type NativeTotpEnvelopeContext } from './native-totp-envelope.mts';
import { prepareNativeTotpEnrollment } from './native-totp-provisioning.mts';
import { readFactor, type NativeFactor, type NativeLockedSession } from './native-mfa-rows.mts';
import { recordFailure, insertPendingFactor, pendingExpiration, activateFactor, consumeFactorStep } from './native-factor-writes.mts';
import type { SessionSqlClient } from './native-session-execution.mts';

export type NativeSessionLock = <T>(token: unknown, work: (client: SessionSqlClient, session: NativeLockedSession) => Promise<T>) => Promise<T>;
export type NativeTotpProfile = {
  nativeTotpUri(seed: Buffer, accountId: number): string;
  matchNativeTotpStep(seed: Buffer, code: unknown, epoch: number, lastStep: number | null): number | null;
};
type Awaitable<T> = T | Promise<T>;
export type NativeTotpCompletion<A, P> = {
  before?: (client: SessionSqlClient, session: NativeLockedSession) => Awaitable<boolean>;
  enroll?: (client: SessionSqlClient, session: NativeLockedSession) => Awaitable<void>;
  denied?: (client: SessionSqlClient, session: NativeLockedSession) => Awaitable<void>;
  activate?: (client: SessionSqlClient, session: NativeLockedSession, factor: Extract<NativeFactor, { state: 'pending' }>) => Awaitable<A>;
  prove?: (client: SessionSqlClient, session: NativeLockedSession, factor: Extract<NativeFactor, { state: 'active' }>) => Awaitable<P>;
};
export type NativeTotpContext = Pick<NativeTotpEnvelopeContext, 'key' | 'keyId' | 'scope'>;
export type NativeTotpEnrollment = { uri: string; expiresAt: string };

// Dependências internas fixadas no adaptador; nenhuma vem do transporte HTTP.
// O lock autentica a sessão e confirma a transação antes de retornar ao chamador.
export function createNativeTotpServiceCore<A = never, P = never>(
  withLock: NativeSessionLock,
  profile: NativeTotpProfile,
  { key, keyId, scope }: NativeTotpContext,
  completion: NativeTotpCompletion<A, P> = {},
) {
  const context = (accountId: number, factorId: string): NativeTotpEnvelopeContext => ({ key, keyId, scope, accountId, factorId });

  function match(factor: NativeFactor, id: number, code: unknown): number | null {
    const seed = openNativeTotpSeed(factor.envelope, context(id, factor.factor_id));
    try {
      const lastStep = factor.last_step === null ? null : Number(factor.last_step);
      return profile.matchNativeTotpStep(seed, code, Number(factor.epoch), lastStep);
    } finally {
      seed.fill(0);
    }
  }

  async function begin(token: unknown): Promise<NativeTotpEnrollment | null> {
    return withLock(token, async (client, session) => {
      if (!session.fresh) return null;
      if (completion.before && !(await completion.before(client, session))) return null;
      const previous = await readFactor(client, session.id);
      if (previous && (previous.state !== 'pending' || previous.pending_valid)) return null;
      if (previous) {
        const remove = 'DELETE FROM public.ntc_native_totp WHERE account_id = $1';
        const removed = await client.query(remove, [session.id]);
        if (removed.rowCount !== 1) throw new Error('Remoção de inscrição expirada não confirmada.');
      }
      const factorId = randomUUID();
      const { envelope, uri } = prepareNativeTotpEnrollment(
        context(session.id, factorId),
        (seed, accountId) => profile.nativeTotpUri(seed, accountId),
      );
      const insert = await insertPendingFactor(client, session, factorId, envelope);
      const expiresAt = pendingExpiration(insert);
      if (completion.enroll) await completion.enroll(client, session);
      return { uri, expiresAt };
    });
  }

  async function activate(token: unknown, code: unknown): Promise<boolean | A> {
    return withLock(token, async (client, session) => {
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

  async function prove(token: unknown, code: unknown): Promise<boolean | P> {
    return withLock(token, async (client, session) => {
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
