import { createCipheriv, createDecipheriv, KeyObject, randomBytes } from 'node:crypto';

// Formato experimental fixo, sem negociação de algoritmo ou fallback de chave.
const version = 'v1';
const algorithm = 'aes-256-gcm';
const seedBytes = 20;
const nonceBytes = 12;
const tagBytes = 16;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const keyIdPattern = /^[a-zA-Z0-9_-]{1,32}$/;

export type NativeTotpEnvelopeContext = {
  key: KeyObject;
  keyId: string;
  scope: string;
  accountId: number;
  factorId: string;
};

export class NativeTotpEnvelopeError extends Error {
  constructor() {
    super('Envelope de fator inválido.');
    this.name = 'NativeTotpEnvelopeError';
  }
}

function contextBytes({
  key,
  keyId,
  scope,
  accountId,
  factorId,
}: NativeTotpEnvelopeContext): Buffer {
  if (
    !(key instanceof KeyObject) ||
    key.type !== 'secret' ||
    key.symmetricKeySize !== 32 ||
    typeof keyId !== 'string' ||
    !keyIdPattern.test(keyId) ||
    typeof scope !== 'string' ||
    !uuid.test(scope) ||
    !Number.isSafeInteger(accountId) ||
    accountId < 1 ||
    accountId > 2147483647 ||
    typeof factorId !== 'string' ||
    !uuid.test(factorId)
  ) {
    throw new NativeTotpEnvelopeError();
  }
  // Separador de domínio, formato, finalidade, implantação, usuário e instância do fator.
  const fields = ['ntc:totp-seed', version, keyId, scope, accountId, factorId];
  return Buffer.from(JSON.stringify(fields), 'utf8');
}

function decode(value: string | undefined, size: number): Buffer {
  if (value === undefined || !/^[A-Za-z0-9_-]+$/.test(value)) throw new NativeTotpEnvelopeError();
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== size || bytes.toString('base64url') !== value) {
    throw new NativeTotpEnvelopeError();
  }
  return bytes;
}

export function generateNativeTotpSeed(): Buffer {
  return randomBytes(seedBytes);
}

// A chave e o contexto são obtidos pelo chamador interno confiável, não por HTTP.
export function sealNativeTotpSeed(seed: unknown, context: NativeTotpEnvelopeContext): string {
  try {
    const aad = contextBytes(context);
    if (!Buffer.isBuffer(seed) || seed.length !== seedBytes) throw new NativeTotpEnvelopeError();
    const nonce = randomBytes(nonceBytes);
    const cipher = createCipheriv(algorithm, context.key, nonce, { authTagLength: tagBytes });
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(seed), cipher.final()]);
    const tag = cipher.getAuthTag();
    const encoded = [nonce, ciphertext, tag].map((bytes) => bytes.toString('base64url'));
    return [version, context.keyId, ...encoded].join('.');
  } catch {
    throw new NativeTotpEnvelopeError();
  }
}

export function openNativeTotpSeed(envelope: unknown, context: NativeTotpEnvelopeContext): Buffer {
  let pending: Buffer | undefined;
  let final: Buffer | undefined;
  try {
    const aad = contextBytes(context);
    if (typeof envelope !== 'string' || envelope.length > 103) throw new NativeTotpEnvelopeError();
    const parts = envelope.split('.');
    if (parts.length !== 5 || parts[0] !== version || parts[1] !== context.keyId) {
      throw new NativeTotpEnvelopeError();
    }
    const nonce = decode(parts[2], nonceBytes);
    const ciphertext = decode(parts[3], seedBytes);
    const tag = decode(parts[4], tagBytes);
    const decipher = createDecipheriv(algorithm, context.key, nonce, { authTagLength: tagBytes });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    pending = decipher.update(ciphertext);
    // Não disponibilizar bytes antes da autenticação da tag pelo OpenSSL.
    final = decipher.final();
    return Buffer.concat([pending, final]);
  } catch {
    throw new NativeTotpEnvelopeError();
  } finally {
    pending?.fill(0);
    final?.fill(0);
  }
}
