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
