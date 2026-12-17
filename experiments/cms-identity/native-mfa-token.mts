export type NativeMfaTokenSigner = {
  tokenExpiration: number;
  sign(expiration: number): Promise<string>;
};

// Only the trusted server signer is used; the existing session sets the upper bound.
export async function issueNativeMfaToken(
  signer: NativeMfaTokenSigner,
  expiresAt: Date,
  now: () => number = Date.now,
): Promise<{ token: string; tokenExpiration: number }> {
  const cap = signer.tokenExpiration;
  if (!Number.isSafeInteger(cap) || cap < 1) {
    throw new Error('Validade do assinante MFA inválida.');
  }
  const deadline = expiresAt.getTime();
  const remaining = Math.floor((deadline - now()) / 1000) - 1;
  const tokenExpiration = Math.min(cap, remaining);
  if (!Number.isSafeInteger(tokenExpiration) || tokenExpiration < 1) {
    throw new Error('Sessão expirada durante rotação.');
  }
  const token = await signer.sign(tokenExpiration);
  if (typeof token !== 'string' || !token || /\s/u.test(token)) {
    throw new Error('Token MFA inválido.');
  }
  if (!(deadline - now() >= 1000)) {
    throw new Error('Sessão expirada durante rotação.');
  }
  return { token, tokenExpiration };
}
