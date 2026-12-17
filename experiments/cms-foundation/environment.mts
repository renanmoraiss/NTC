export type FixtureEnvironment = Readonly<Record<string, string | undefined>>;

const databaseName = 'ntc_cms_poc';

export function isLocalPersistenceAllowed(env: FixtureEnvironment = process.env): boolean {
  return (
    env.NTC_CMS_PERSISTENCE_LOCAL === '1' &&
    env.NTC_CMS_POC === '1' &&
    !env.CI &&
    !env.GITHUB_ACTIONS &&
    !env.RUNNER_ENVIRONMENT &&
    !env.RUNNER_OS &&
    !env.GITHUB_SHA &&
    !env.GITHUB_RUN_ID &&
    !env.GITHUB_RUN_ATTEMPT &&
    !env.RUNNER_TEMP &&
    !env.NTC_CMS_PERSISTENCE_CI &&
    !env.NTC_CMS_NATIVE_NEXT_CI &&
    !env.NTC_CMS_MODEL_CI &&
    !env.VERCEL &&
    /^local-[a-f0-9]{32}$/.test(env.NTC_CMS_PERSISTENCE_LABEL ?? '')
  );
}

export function isPersistenceFixtureAllowed(env: FixtureEnvironment = process.env): boolean {
  return (
    isLocalPersistenceAllowed(env) ||
    (!env.NTC_CMS_PERSISTENCE_LOCAL &&
      !env.NTC_CMS_NATIVE_NEXT_LOCAL &&
      !env.NTC_CMS_MODEL_LOCAL &&
      !env.VERCEL &&
      env.NTC_CMS_POC === '1' &&
      env.CI === 'true' &&
      env.GITHUB_ACTIONS === 'true' &&
      env.RUNNER_ENVIRONMENT === 'github-hosted' &&
      env.RUNNER_OS === 'Linux' &&
      env.NTC_CMS_PERSISTENCE_CI === '1' &&
      /^ci-[a-f0-9]{32}$/.test(env.NTC_CMS_PERSISTENCE_LABEL ?? ''))
  );
}

export function readProbeEnvironment(env: FixtureEnvironment = process.env): {
  connectionString: string;
} {
  if (env.NTC_CMS_PERSISTENCE_LOCAL && !isLocalPersistenceAllowed(env)) {
    throw new Error('Ambiente de persistência Docker local não autorizado.');
  }
  const localDocker = isLocalPersistenceAllowed(env);
  if (env.NTC_CMS_POC !== '1') {
    throw new Error('Prova de conceito não autorizada: defina NTC_CMS_POC=1.');
  }

  let url: URL;
  try {
    url = new URL(env.NTC_CMS_POC_DATABASE_URL ?? '');
  } catch {
    throw new Error('URL PostgreSQL ausente ou inválida.');
  }

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.port !== (localDocker ? '15433' : '5432') ||
    (localDocker && !/^[a-f0-9]{64}$/.test(url.password)) ||
    url.username !== databaseName ||
    !url.password ||
    url.pathname !== '/' + databaseName ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Use somente o banco e usuário descartáveis ntc_cms_poc na porta local autorizada.',
    );
  }

  return { connectionString: url.href };
}
