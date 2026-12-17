// Seleciona o transporte sem abrir conexão, inclusive nos testes unitários.
type TransportEnvironment = Readonly<Record<string, string | undefined>>;
export type ConcurrencyTransport = {
  command: string;
  prefix: string[];
  env: Record<string, string | undefined>;
};

export function concurrencyTransport(
  args: readonly string[], environment: TransportEnvironment, platform: string,
): ConcurrencyTransport {
  const [flag, target] = args;
  if (args.length !== 2 || !target || !environment.PGPASSWORD || environment.VERCEL) {
    throw new Error('Transporte de concorrência não autorizado.');
  }

  if (flag === '--local-poc' && !environment.CI && !environment.GITHUB_ACTIONS) {
    return {
      command: target,
      prefix: [],
      env: Object.fromEntries(Object.entries(environment).filter(([key]) => !/^PG/i.test(key))),
    };
  }

  const hosted =
    flag === '--ci-poc' &&
    environment.CI === 'true' &&
    environment.GITHUB_ACTIONS === 'true' &&
    environment.RUNNER_ENVIRONMENT === 'github-hosted' &&
    environment.RUNNER_OS === 'Linux' &&
    environment.NTC_POSTGRES_CI === '1' &&
    !environment.NTC_POSTGRES_LOCAL;
  const localDocker =
    flag === '--local-docker-poc' &&
    environment.NTC_POSTGRES_LOCAL === '1' &&
    !environment.CI &&
    !environment.GITHUB_ACTIONS &&
    !environment.RUNNER_ENVIRONMENT &&
    !environment.RUNNER_OS &&
    !environment.NTC_POSTGRES_CI;

  if (
    (!hosted && !localDocker) ||
    platform !== 'linux' ||
    !/^[a-f0-9]{64}$/.test(target) ||
    !/^[a-f0-9]{64}$/.test(environment.PGPASSWORD)
  ) {
    throw new Error('Transporte de concorrência não autorizado.');
  }

  // O script de provisionamento valida este ID antes de invocar o runner.
  // Não herdar configuração Docker, PG, tokens ou credenciais do runner.
  return {
    command: '/usr/bin/docker',
    prefix: [
      '--host',
      'unix:///var/run/docker.sock',
      'exec',
      '-i',
      '--user',
      'postgres',
      '--env',
      'PGPASSWORD',
      '--env',
      'PGAPPNAME',
      '--env',
      'PGCONNECT_TIMEOUT',
      '--env',
      'PGCLIENTENCODING',
      target,
      'psql',
    ],
    env: { LANG: 'C.UTF-8' },
  };
}
