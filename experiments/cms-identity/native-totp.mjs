import { generateURI, ScureBase32Plugin, verifySync } from 'otplib';
import { createNativeTotpProfile } from './native-totp-profile.mts';

const base32 = new ScureBase32Plugin();
export const { nativeTotpUri, matchNativeTotpStep } = createNativeTotpProfile({
  encode: (seed) => base32.encode(seed),
  generateURI,
  verify: verifySync,
});
