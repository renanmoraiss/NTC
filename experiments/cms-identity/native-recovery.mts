import { createHash, randomBytes } from 'node:crypto';

type RecoveryCode = { code: string; digest: string };

function hashRecoveryCode(factorId: string, code: string): string {
  return createHash('sha256')
    .update(JSON.stringify(['ntc:recovery:v1', factorId, code]))
    .digest('hex');
}

export function recoveryDigest(factorId: string, code: unknown): string | null {
  if (typeof code !== 'string' || code.length !== 32 || !/^[0-9a-f]{32}$/.test(code)) {
    return null;
  }
  return hashRecoveryCode(factorId, code);
}

// Códigos de 128 bits; o hash sem chave é suficiente contra busca exaustiva.
export function generateRecoveryBatch(factorId: string): RecoveryCode[] {
  const codes = new Set<string>();
  while (codes.size < 8) codes.add(randomBytes(16).toString('hex'));
  return Array.from(codes, (code) => ({ code, digest: hashRecoveryCode(factorId, code) }));
}
