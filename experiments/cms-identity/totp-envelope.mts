import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

type Row = Record<string, unknown>;
export type TotpEnvelope = { nonce: Buffer; ciphertext: Buffer; authTag: Buffer };
const isRow = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function contextBytes(context: unknown): Buffer {
  if (
    !isRow(context) ||
    typeof context.accountId !== 'string' ||
    typeof context.factorId !== 'string' ||
    !uuid.test(context.accountId) ||
    !uuid.test(context.factorId) ||
    typeof context.keyVersion !== 'number' ||
    !Number.isInteger(context.keyVersion) ||
    context.keyVersion < 1 ||
    context.keyVersion > 2147483647
  ) {
    throw new Error('Contexto criptográfico MFA inválido.');
  }
  return Buffer.from(
    'ntc:totp:v1:' + context.accountId + ':' + context.factorId + ':' + context.keyVersion,
    'ascii',
  );
}

function requireKey(key: unknown): asserts key is Buffer {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error('Contexto criptográfico MFA inválido.');
  }
}

export function sealTotpSecret(secret: unknown, key: unknown, context: unknown): TotpEnvelope {
  requireKey(key);
  const aad = contextBytes(context);
  if (!Buffer.isBuffer(secret) || secret.length !== 20) {
    throw new Error('Segredo TOTP inválido.');
  }
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
  return { nonce, ciphertext, authTag: cipher.getAuthTag() };
}

export function openTotpSecret(envelope: unknown, key: unknown, context: unknown): Buffer {
  requireKey(key);
  const aad = contextBytes(context);
  if (
    !isRow(envelope) ||
    !Buffer.isBuffer(envelope.nonce) ||
    envelope.nonce.length !== 12 ||
    !Buffer.isBuffer(envelope.ciphertext) ||
    envelope.ciphertext.length !== 20 ||
    !Buffer.isBuffer(envelope.authTag) ||
    envelope.authTag.length !== 16
  ) {
    throw new Error('Envelope MFA inválido.');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, envelope.nonce, { authTagLength: 16 });
  decipher.setAAD(aad);
  decipher.setAuthTag(envelope.authTag);
  const partial = decipher.update(envelope.ciphertext);
  let final: Buffer | undefined;
  try {
    final = decipher.final();
    return Buffer.concat([partial, final]);
  } catch {
    throw new Error('Envelope MFA não autenticado.');
  } finally {
    partial.fill(0);
    final?.fill(0);
  }
}
