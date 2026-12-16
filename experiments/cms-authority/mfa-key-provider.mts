import { randomBytes, randomUUID } from 'node:crypto';
import { openTotpSecret, sealTotpSecret, type TotpEnvelope } from '../cms-identity/totp-envelope.mts';

const unavailable = () => new Error('Provedor criptográfico MFA indisponível.');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value);
const isUuid = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
const isVersion = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 2147483647;
const validBuffer = (value: unknown, size: number): value is Buffer => Buffer.isBuffer(value) && value.length === size;
type Binding = Readonly<{ accountId: string; factorId: string; keyId: string; keyVersion: number }>;
type KeyedEnvelope = TotpEnvelope & Pick<Binding, 'keyId' | 'keyVersion'>;
type KeyRecord = { version: number; generation: symbol; key: Buffer; activated: boolean; ordinal: number };
type MaybePromise<T> = T | Promise<T>;
type Usage = { reserveUse(binding: Binding): MaybePromise<unknown> };
type Sealer = { seal(binding: Binding, ordinal: string, secret: Buffer): MaybePromise<unknown> };
type CancelOptions = Readonly<{ signal: AbortSignal }>;
type ManagedDependencies = {
  usage: { reserveUse(binding: Binding, options: CancelOptions): MaybePromise<unknown> };
  crypto: {
    seal(binding: Binding, ordinal: string, secret: Buffer, options: CancelOptions): MaybePromise<unknown>;
    open(binding: Binding, envelope: TotpEnvelope, options: CancelOptions): MaybePromise<unknown>;
  };
  sealLimit?: number; openLimit?: number; sealTimeoutMs?: number; openTimeoutMs?: number;
};
type ExecutionContext = { signal: AbortSignal; ensureLive(): void };

function bindingSnapshot(input: unknown): Binding {
  if (!isRow(input)) throw unavailable();
  const { accountId, factorId, keyId, keyVersion } = input;
  if (!isUuid(accountId) || !isUuid(factorId) || !isUuid(keyId) || !isVersion(keyVersion)) {
    throw unavailable();
  }
  return Object.freeze({ accountId, factorId, keyId, keyVersion });
}

function usageOrdinal(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,6}$/.test(value)) throw unavailable();
  const ordinal = Number(value);
  if (ordinal > 1048576) throw unavailable();
  return ordinal;
}

function envelopeSnapshot(value: unknown): TotpEnvelope {
  if (
    !isRow(value) || !validBuffer(value.nonce, 12) ||
    !validBuffer(value.ciphertext, 20) ||
    !validBuffer(value.authTag, 16)
  ) {
    throw unavailable();
  }
  return {
    nonce: Buffer.from(value.nonce),
    ciphertext: Buffer.from(value.ciphertext),
    authTag: Buffer.from(value.authTag),
  };
}

// Adaptador confiável: uma reserva confirmada autoriza uma única chamada ao provedor.
// Nenhum retry, inclusive quando o provedor pode ter cifrado e perdido a resposta.
export function createAuthorizedMfaSealer({ usage, crypto }: { usage: Usage; crypto: Sealer }) {
  return async (input: unknown, secret: unknown): Promise<KeyedEnvelope> => {
    let copy: Buffer | undefined;
    try {
      const binding = bindingSnapshot(input);
      if (!validBuffer(secret, 20)) throw unavailable();
      copy = Buffer.from(secret);
      const ordinal = await usage.reserveUse(binding);
      if (typeof ordinal !== 'string') throw unavailable();
      usageOrdinal(ordinal);
      const result = await crypto.seal(binding, ordinal, copy);
      if (!isRow(result) || result.keyId !== binding.keyId || result.keyVersion !== binding.keyVersion) {
        throw unavailable();
      }
      return { ...envelopeSnapshot(result), keyId: binding.keyId, keyVersion: binding.keyVersion };
    } catch {
      throw unavailable();
    } finally {
      copy?.fill(0);
    }
  };
}

// Referência efêmera, exclusivamente experimental. Não é um KMS durável.
// Ordinais são declarações do adaptador confiável, não provas de autorização remotas.
export function createExperimentalMfaKeyProvider() {
  const history = new Map<string, KeyRecord>();
  let generation = Symbol('fenced');
  let active: string | null = null;
  let highestActivated = 0;

  function record(binding: Binding): KeyRecord {
    const entry = history.get(binding.keyId);
    if (!entry || entry.version !== binding.keyVersion) throw unavailable();
    return entry;
  }

  const provision = Object.freeze({
    async provisionKey(input: unknown = {}): Promise<string> {
      if (!isRow(input)) throw unavailable();
      const { version } = input;
      if (!isVersion(version) || version <= highestActivated || active !== null) {
        throw unavailable();
      }
      const keyId = randomUUID();
      if (history.has(keyId)) throw unavailable();
      history.set(keyId, {
        version,
        generation,
        key: randomBytes(32),
        activated: false,
        ordinal: 0,
      });
      return keyId;
    },
  });
  const control = Object.freeze({
    fence() {
      active = null;
      generation = Symbol('fenced');
    },
    activate(plan: unknown) {
      if (!isRow(plan)) throw unavailable();
      const { version, keyId } = plan;
      if (!isUuid(keyId)) throw unavailable();
      const entry = history.get(keyId);
      if (
        active !== null ||
        !isVersion(version) ||
        version <= highestActivated ||
        !entry ||
        entry.version !== version ||
        entry.generation !== generation ||
        entry.activated
      ) {
        throw unavailable();
      }
      entry.activated = true;
      highestActivated = version;
      active = keyId;
    },
  });
  const crypto = Object.freeze({
    async seal(input: unknown, reservedOrdinal: unknown, secret: unknown): Promise<KeyedEnvelope> {
      try {
        const binding = bindingSnapshot(input);
        const ordinal = usageOrdinal(reservedOrdinal);
        const entry = record(binding);
        if (active !== binding.keyId || ordinal <= entry.ordinal || !validBuffer(secret, 20)) {
          throw unavailable();
        }
        // Rejeitar ordinais antigos, inclusive em execução fora de ordem. Nunca devolver orçamento.
        entry.ordinal = ordinal;
        const envelope = sealTotpSecret(secret, entry.key, binding);
        return { ...envelope, keyId: binding.keyId, keyVersion: binding.keyVersion };
      } catch {
        throw unavailable();
      }
    },
    async open(input: unknown, envelope: unknown): Promise<Buffer> {
      try {
        const binding = bindingSnapshot(input);
        const entry = record(binding);
        if (!entry.activated) throw unavailable();
        return openTotpSecret(envelopeSnapshot(envelope), entry.key, binding);
      } catch {
        throw unavailable();
      }
    },
  });
  return Object.freeze({ provision, control, crypto });
}

// Controle local de admissão e deadline. AbortSignal solicita cancelamento;
// somente a resolução da chamada libera sua vaga, inclusive após timeout.
export function createManagedMfaOperations({
  usage,
  crypto,
  sealLimit = 4,
  openLimit = 8,
  sealTimeoutMs = 5000,
  openTimeoutMs = 2000,
}: ManagedDependencies) {
  function validInteger(value: unknown, maximum: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= maximum;
  }
  if (
    !validInteger(sealLimit, 64) ||
    !validInteger(openLimit, 64) ||
    !validInteger(sealTimeoutMs, 5000) ||
    !validInteger(openTimeoutMs, 5000)
  ) {
    throw unavailable();
  }
  const sealing = new Set<() => void>();
  const opening = new Set<() => void>();
  let stopped = false;

  async function run<T>(pending: Set<() => void>, limit: number, timeoutMs: number, execute: (context: ExecutionContext) => MaybePromise<T>, dispose: (result: T) => void = () => {}): Promise<T> {
    if (stopped || pending.size >= limit) throw unavailable();
    return new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      const deadline = performance.now() + timeoutMs;
      let completed = false;
      function fail() {
        if (completed) return;
        completed = true;
        clearTimeout(timer);
        reject(unavailable());
      }
      function abort() {
        if (completed) return;
        fail();
        controller.abort();
      }
      function ensureLive() {
        if (stopped || controller.signal.aborted || performance.now() >= deadline) {
          abort();
          throw unavailable();
        }
      }
      const timer = setTimeout(abort, timeoutMs);
      pending.add(abort);
      void (async () => {
        try {
          ensureLive();
          const result = await execute({ signal: controller.signal, ensureLive });
          if (completed || stopped || performance.now() >= deadline) {
            dispose(result);
            abort();
            return;
          }
          completed = true;
          resolve(result);
        } catch {
          fail();
        } finally {
          clearTimeout(timer);
          pending.delete(abort);
        }
      })();
    });
  }

  function seal(input: unknown, secret: unknown): Promise<KeyedEnvelope> {
    return run(sealing, sealLimit, sealTimeoutMs, ({ signal, ensureLive }) => {
      const authorized = createAuthorizedMfaSealer({
        usage: {
          async reserveUse(binding) {
            ensureLive();
            const ordinal = await usage.reserveUse(binding, { signal });
            ensureLive();
            return ordinal;
          },
        },
        crypto: {
          seal(binding, ordinal, copy) {
            ensureLive();
            return crypto.seal(binding, ordinal, copy, { signal });
          },
        },
      });
      return authorized(input, secret);
    });
  }

  function open(input: unknown, envelope: unknown): Promise<Buffer> {
    return run(
      opening,
      openLimit,
      openTimeoutMs,
      async ({ signal, ensureLive }) => {
        const binding = bindingSnapshot(input);
        const snapshot = envelopeSnapshot(envelope);
        ensureLive();
        const plaintext = await crypto.open(binding, snapshot, { signal });
        if (!validBuffer(plaintext, 20)) {
          if (Buffer.isBuffer(plaintext)) plaintext.fill(0);
          throw unavailable();
        }
        return plaintext;
      },
      (plaintext) => plaintext.fill(0),
    );
  }

  const control = Object.freeze({
    stop() {
      stopped = true;
      for (const abort of [...sealing, ...opening]) abort();
    },
    status() {
      return Object.freeze({ stopped, sealing: sealing.size, opening: opening.size });
    },
  });
  return Object.freeze({ seal, open, control });
}
