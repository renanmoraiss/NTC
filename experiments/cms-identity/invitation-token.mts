import { createHash, randomBytes } from 'node:crypto';

// Tokens de convite são aleatórios, não senhas humanas.
export function invitationVerifier(token: unknown): string {
  if (typeof token !== 'string' || token.length !== 64 || !/^[0-9a-f]{64}$/.test(token)) {
    throw new Error('Token de convite inválido.');
  }
  return createHash('sha256').update(Buffer.from(token, 'hex')).digest('hex');
}

export function createInvitationToken(): { token: string; verifier: string } {
  const token = randomBytes(32).toString('hex');
  return { token, verifier: invitationVerifier(token) };
}
