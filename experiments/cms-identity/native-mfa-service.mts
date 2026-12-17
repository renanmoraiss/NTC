import { createNativeMfaServiceCore, type NativeMfaSigner } from './native-mfa-service-core.mts';
import { bindNativeFactorLock } from './native-totp-enrollment.mts';
import type { NativeTotpContext, NativeTotpProfile } from './native-totp-service.mts';

type CollectionConfig = { auth: { tokenExpiration: number } };
type SigningPorts<P, C, F> = {
  collectionConfig(payload: P): C;
  fieldsToSign(input: {
    collectionConfig: C;
    email: string;
    user: { id: number; email: string; collection: 'users' };
    sid: string;
  }): F;
  secret(payload: P): string;
  sign(input: {
    fieldsToSign: F;
    secret: string;
    tokenExpiration: number;
  }): Promise<{ token: string }>;
};

// Trusted framework binding only. The core owns session rotation and expiry checks.
export function createNativeMfaAdapter<P extends object, C extends CollectionConfig, F>(
  withLock: Parameters<typeof bindNativeFactorLock<P>>[0],
  profile: NativeTotpProfile,
  ports: SigningPorts<P, C, F>,
) {
  return function createNativeMfaService(payload: P, context: NativeTotpContext) {
    const prepareSigner: NativeMfaSigner = (id, email, sid) => {
      const collectionConfig = ports.collectionConfig(payload);
      const fieldsToSign = ports.fieldsToSign({
        collectionConfig,
        email,
        user: { id, email, collection: 'users' },
        sid,
      });
      return {
        tokenExpiration: collectionConfig.auth.tokenExpiration,
        async sign(tokenExpiration) {
          const signed = await ports.sign({
            fieldsToSign,
            secret: ports.secret(payload),
            tokenExpiration,
          });
          return signed.token;
        },
      };
    };
    return createNativeMfaServiceCore(
      bindNativeFactorLock(withLock, payload),
      profile,
      prepareSigner,
      context,
    );
  };
}
