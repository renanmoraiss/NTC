import { createHash, randomBytes } from 'node:crypto';

export function recoveryDigest(factorId, code) {
  if (typeof code !== 'string' || code.length !== 32 || !/^[0-9a-f]{32}$/.test(code)) {
    return null;
  }
  return createHash('sha256')
    .update(JSON.stringify(['ntc:recovery:v1', factorId, code]))
    .digest('hex');
}

// Códigos de 128 bits; o hash sem chave é suficiente contra busca exaustiva.
export function generateRecoveryBatch(factorId) {
  const codes = new Set();
  while (codes.size < 8) codes.add(randomBytes(16).toString('hex'));
  return Array.from(codes, (code) => ({ code, digest: recoveryDigest(factorId, code) }));
}
