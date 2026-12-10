import { randomBytes, randomUUID } from 'node:crypto';
import { openTotpSecret, sealTotpSecret } from '../cms-identity/totp-envelope.mjs';

const unavailable = () => new Error('Provedor criptográfico MFA indisponível.');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isUuid = (value) => typeof value === 'string' && uuid.test(value);
const isVersion = (value) => Number.isInteger(value) && value >= 1 && value <= 2147483647;
const validBuffer = (value, size) => Buffer.isBuffer(value) && value.length === size;

function bindingSnapshot(input) {
  const { accountId, factorId, keyId, keyVersion } = input ?? {};
  if (!isUuid(accountId) || !isUuid(factorId) || !isUuid(keyId) || !isVersion(keyVersion)) {
    throw unavailable();
  }
  return Object.freeze({ accountId, factorId, keyId, keyVersion });
}

function usageOrdinal(value) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,6}$/.test(value)) throw unavailable();
  const ordinal = Number(value);
  if (ordinal > 1048576) throw unavailable();
  return ordinal;
}

function envelopeSnapshot(value) {
  if (
    !validBuffer(value?.nonce, 12) ||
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
export function createAuthorizedMfaSealer({ usage, crypto }) {
  return async (input, secret) => {
    let copy;
    try {
      const binding = bindingSnapshot(input);
      if (!validBuffer(secret, 20)) throw unavailable();
      copy = Buffer.from(secret);
      const ordinal = await usage.reserveUse(binding);
      usageOrdinal(ordinal);
      const result = await crypto.seal(binding, ordinal, copy);
      if (result?.keyId !== binding.keyId || result.keyVersion !== binding.keyVersion) {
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
  const history = new Map();
  let generation = Symbol('fenced');
  let active = null;
  let highestActivated = 0;

  function record(binding) {
    const entry = history.get(binding.keyId);
    if (!entry || entry.version !== binding.keyVersion) throw unavailable();
    return entry;
  }

  const provision = Object.freeze({
    async provisionKey({ version } = {}) {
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
    activate(plan) {
      const { version, keyId } = plan ?? {};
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
    async seal(input, reservedOrdinal, secret) {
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
    async open(input, envelope) {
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
