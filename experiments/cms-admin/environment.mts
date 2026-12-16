type AdminEnvironment = Readonly<Record<string, string | undefined>>;
type AdminHeaders = Pick<Headers, 'get'>;

export const adminOrigin = 'http://127.0.0.1:3200';
const databaseName = 'ntc_cms_admin_poc';

export function isLocalAdminFixtureAllowed(env: AdminEnvironment = process.env): boolean {
  return (
    env.NTC_CMS_ADMIN_HTTP_LOCAL === '1' &&
    env.NTC_CMS_ADMIN_POC === '1' &&
    !env.CI &&
    !env.GITHUB_ACTIONS &&
    !env.RUNNER_ENVIRONMENT &&
    !env.RUNNER_OS &&
    !env.GITHUB_SHA &&
    !env.GITHUB_RUN_ID &&
    !env.GITHUB_RUN_ATTEMPT &&
    !env.RUNNER_TEMP &&
    !env.NTC_CMS_ADMIN_HTTP_CI &&
    !env.VERCEL
  );
}

export function isAdminFixtureEnvironmentAllowed(env: AdminEnvironment = process.env): boolean {
  return (
    isLocalAdminFixtureAllowed(env) ||
    (env.NTC_CMS_ADMIN_POC === '1' &&
      !env.NTC_CMS_ADMIN_HTTP_LOCAL &&
      !env.VERCEL &&
      env.CI === 'true' &&
      env.GITHUB_ACTIONS === 'true' &&
      env.RUNNER_ENVIRONMENT === 'github-hosted' &&
      env.RUNNER_OS === 'Linux' &&
      env.NTC_CMS_ADMIN_HTTP_CI === '1')
  );
}

export function isAdminEnvironmentAllowed(env: AdminEnvironment = process.env): boolean {
  if (env.NTC_CMS_ADMIN_POC !== '1' || env.VERCEL) return false;
  if (env.NTC_CMS_ADMIN_HTTP_LOCAL) return isLocalAdminFixtureAllowed(env);
  if (!env.CI && !env.GITHUB_ACTIONS && !env.NTC_CMS_ADMIN_HTTP_CI) return true;
  return (
    env.CI === 'true' &&
    env.GITHUB_ACTIONS === 'true' &&
    env.RUNNER_ENVIRONMENT === 'github-hosted' &&
    env.RUNNER_OS === 'Linux' &&
    env.NTC_CMS_ADMIN_HTTP_CI === '1'
  );
}

export function readAdminEnvironment(env: AdminEnvironment = process.env): { connectionString: string; secret: string } {
  if (!isAdminEnvironmentAllowed(env)) {
    throw new Error('Painel experimental exige ambiente local ou CI descartável autorizado.');
  }

  let url: URL;
  try {
    const connectionString = env.NTC_CMS_ADMIN_DATABASE_URL;
    if (typeof connectionString !== 'string') throw new Error();
    url = new URL(connectionString);
  } catch {
    throw new Error('URL PostgreSQL administrativa ausente ou inválida.');
  }

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.port !== (isLocalAdminFixtureAllowed(env) ? '15432' : '5432') ||
    (isLocalAdminFixtureAllowed(env) && !/^[a-f0-9]{64}$/.test(url.password)) ||
    url.username !== databaseName ||
    !url.password ||
    url.pathname !== '/' + databaseName ||
    url.search ||
    url.hash
  ) {
    throw new Error('Use somente o banco administrativo descartável ntc_cms_admin_poc.');
  }

  const secret = env.NTC_CMS_ADMIN_SECRET;
  if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) {
    throw new Error('Segredo administrativo inválido: gere 32 bytes aleatórios em hexadecimal.');
  }

  return { connectionString: url.href, secret };
}

// Defesa adicional contra DNS rebinding e requisições de outras origens.
// Não substitui autenticação nem autoriza a publicação deste experimento.
export function isLocalAdminRequest(method: string, headers: AdminHeaders, env: AdminEnvironment = process.env): boolean {
  if (!isAdminEnvironmentAllowed(env)) return false;
  if (headers.get('host') !== '127.0.0.1:3200') return false;
  const forwardedHost = headers.get('x-forwarded-host');
  if (forwardedHost && forwardedHost !== '127.0.0.1:3200') return false;
  const origin = headers.get('origin');
  if (origin !== null && origin !== adminOrigin) return false;
  if (headers.get('sec-fetch-site') === 'cross-site') return false;
  return ['GET', 'HEAD', 'OPTIONS'].includes(method) || origin === adminOrigin;
}
