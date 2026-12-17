import {
  generateNativeTotpSeed,
  sealNativeTotpSeed,
  type NativeTotpEnvelopeContext,
} from './native-totp-envelope.mts';

// Keep the plaintext buffer lifetime synchronous. The URI still contains a secret.
export function prepareNativeTotpEnrollment(
  context: NativeTotpEnvelopeContext,
  uriForSeed: (seed: Buffer, accountId: number) => string,
): { envelope: string; uri: string } {
  const seed = generateNativeTotpSeed();
  try {
    const envelope = sealNativeTotpSeed(seed, context);
    const uri = uriForSeed(seed, context.accountId);
    if (typeof uri !== 'string' || !uri || /\s/u.test(uri)) {
      throw new Error('URI de inscrição inválida.');
    }
    return { envelope, uri };
  } finally {
    seed.fill(0);
  }
}
