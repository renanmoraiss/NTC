import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const maxCounter = (1n << 64n) - 1n;
const keyLengths = new Map([
  ['sha1', 20],
  ['sha256', 32],
  ['sha512', 64],
]);

function requireSecret(secret: unknown, algorithm: string): asserts secret is Buffer {
  if (
    !keyLengths.has(algorithm) ||
    !Buffer.isBuffer(secret) ||
    secret.length !== keyLengths.get(algorithm)
  ) {
    throw new Error('Segredo ou algoritmo OTP inválido.');
  }
}

// Perfil fixo do CMS: 160 bits, Base32 canônico, sem padding.
export function createTotpSecret(): Buffer {
  return randomBytes(20);
}

export function encodeTotpSecret(secret: unknown): string {
  requireSecret(secret, 'sha1');
  let bits = 0;
  let value = 0;
  let result = '';
  for (const byte of secret) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += alphabet.charAt((value >>> bits) & 31);
    }
    value &= (1 << bits) - 1;
  }
  return result;
}

export function decodeTotpSecret(encoded: unknown): Buffer {
  if (typeof encoded !== 'string' || encoded.length !== 32 || !/^[A-Z2-7]{32}$/.test(encoded)) {
    throw new Error('Formato de segredo TOTP inválido.');
  }
  const result = Buffer.alloc(20);
  let bits = 0;
  let value = 0;
  let offset = 0;
  for (const char of encoded) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      result[offset++] = (value >>> bits) & 255;
      value &= (1 << bits) - 1;
    }
  }
  return result;
}

// Primitiva para vetores RFC; algoritmo e dígitos são parâmetros internos, nunca do cliente.
export function hotp(secret: unknown, counter: unknown, algorithm = 'sha1', digits = 6): string {
  requireSecret(secret, algorithm);
  if (typeof counter !== 'bigint' || counter < 0n || counter > maxCounter) {
    throw new Error('Contador OTP inválido.');
  }
  if (digits !== 6 && digits !== 8) throw new Error('Quantidade de dígitos OTP inválida.');

  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(counter);
  const digest = createHmac(algorithm, secret).update(message).digest();
  const offset = digest.readUInt8(digest.length - 1) & 15;
  const truncated = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(truncated % 10 ** digits).padStart(digits, '0');
}

export function totpTimeStep(nowMs: unknown): bigint {
  if (typeof nowMs !== 'number' || !Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error('Tempo TOTP inválido.');
  return BigInt(nowMs) / 30000n;
}

// Não autentica nem consome o código. Somente identifica um contador único.
// nowMs é obtido do relógio confiável do servidor, nunca do cliente.
export function matchTotpTimeStep(secret: unknown, code: unknown, nowMs: unknown): bigint | null {
  requireSecret(secret, 'sha1');
  const current = totpTimeStep(nowMs);
  if (typeof code !== 'string' || code.length !== 6 || !/^[0-9]{6}$/.test(code)) return null;

  const submitted = Buffer.from(code, 'ascii');
  const matches: bigint[] = [];
  for (const offset of [-1n, 0n, 1n]) {
    const counter = current + offset;
    if (counter < 0n) continue;
    const expected = Buffer.from(hotp(secret, counter), 'ascii');
    if (timingSafeEqual(submitted, expected)) matches.push(counter);
  }
  // Não escolher arbitrariamente quando o mesmo código coincide em dois períodos.
  return matches.length === 1 ? (matches[0] ?? null) : null;
}
