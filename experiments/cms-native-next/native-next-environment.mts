import { createSecretKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import {
  isLocalPersistenceAllowed,
  isPersistenceFixtureAllowed,
  readProbeEnvironment,
} from '../cms-foundation/environment.mts';
import type { FixtureEnvironment } from '../cms-foundation/environment.mts';

export const nativeNextOrigin = 'http://127.0.0.1:3201';

type NativeNextEnvironment = {
  connectionString: string;
  origin: typeof nativeNextOrigin;
  secret: string;
};
type NativeNextMfaContext = {
  key: KeyObject;
  admissionKey: KeyObject;
  keyId: 'next-mfa-ci';
  scope: string;
};

export function readNativeNextEnvironment(
  env: FixtureEnvironment = process.env,
): NativeNextEnvironment {
  const secret = env.NTC_CMS_NATIVE_NEXT_SECRET ?? '';
  if (
    !isPersistenceFixtureAllowed(env) ||
    (isLocalPersistenceAllowed(env)
      ? env.NTC_CMS_NATIVE_NEXT_LOCAL !== '1'
      : env.NTC_CMS_NATIVE_NEXT_CI !== '1') ||
    !/^[a-f0-9]{64}$/.test(secret)
  ) {
    throw new Error('Integração Next nativa exclusiva do CI descartável.');
  }
  return {
    ...readProbeEnvironment(env),
    origin: nativeNextOrigin,
    secret,
  };
}

export function readNativeNextMfaContext(
  env: FixtureEnvironment = process.env,
): NativeNextMfaContext {
  const { secret } = readNativeNextEnvironment(env);
  const key = env.NTC_CMS_NATIVE_MFA_KEY ?? '';
  const scope = env.NTC_CMS_NATIVE_MFA_SCOPE ?? '';
  const admission = env.NTC_CMS_NATIVE_ADMISSION_KEY ?? '';
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  if (
    !/^[a-f0-9]{64}$/.test(key) ||
    !/^[a-f0-9]{64}$/.test(admission) ||
    new Set([key, admission, secret]).size !== 3 ||
    !uuid.test(scope)
  ) {
    throw new Error('Contexto MFA Next indisponível.');
  }
  const bytes = Buffer.from(key, 'hex');
  const admissionBytes = Buffer.from(admission, 'hex');
  try {
    return {
      key: createSecretKey(bytes),
      admissionKey: createSecretKey(admissionBytes),
      keyId: 'next-mfa-ci',
      scope,
    };
  } finally {
    bytes.fill(0);
    admissionBytes.fill(0);
  }
}
