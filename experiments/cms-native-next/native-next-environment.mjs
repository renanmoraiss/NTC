import { createSecretKey } from 'node:crypto';
import { readProbeEnvironment } from './environment.mjs';

export const nativeNextOrigin = 'http://127.0.0.1:3201';

export function readNativeNextEnvironment(env = process.env) {
  if (
    env.CI !== 'true' ||
    env.GITHUB_ACTIONS !== 'true' ||
    env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    env.RUNNER_OS !== 'Linux' ||
    env.NTC_CMS_PERSISTENCE_CI !== '1' ||
    env.NTC_CMS_NATIVE_NEXT_CI !== '1' ||
    env.VERCEL ||
    !/^ci-[a-f0-9]{32}$/.test(env.NTC_CMS_PERSISTENCE_LABEL ?? '') ||
    !/^[a-f0-9]{64}$/.test(env.NTC_CMS_NATIVE_NEXT_SECRET ?? '')
  ) {
    throw new Error('Integração Next nativa exclusiva do CI descartável.');
  }
  return {
    ...readProbeEnvironment(env),
    origin: nativeNextOrigin,
    secret: env.NTC_CMS_NATIVE_NEXT_SECRET,
  };
}

export function readNativeNextMfaContext(env = process.env) {
  readNativeNextEnvironment(env);
  const key = env.NTC_CMS_NATIVE_MFA_KEY ?? '';
  const scope = env.NTC_CMS_NATIVE_MFA_SCOPE ?? '';
  const admission = env.NTC_CMS_NATIVE_ADMISSION_KEY ?? '';
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  if (
    !/^[a-f0-9]{64}$/.test(key) ||
    !/^[a-f0-9]{64}$/.test(admission) ||
    new Set([key, admission, env.NTC_CMS_NATIVE_NEXT_SECRET]).size !== 3 ||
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
