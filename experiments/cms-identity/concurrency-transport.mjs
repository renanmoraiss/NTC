// Seleciona o transporte sem abrir conexão, inclusive nos testes unitários.
export function concurrencyTransport(args, environment, platform) {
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

  if (
    flag !== '--ci-poc' ||
    platform !== 'linux' ||
    environment.CI !== 'true' ||
    environment.GITHUB_ACTIONS !== 'true' ||
    environment.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    environment.RUNNER_OS !== 'Linux' ||
    environment.NTC_POSTGRES_CI !== '1' ||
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
