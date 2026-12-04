export const adminOrigin = 'http://127.0.0.1:3200';
const databaseName = 'ntc_cms_admin_poc';

export function readAdminEnvironment(env = process.env) {
  if (env.NTC_CMS_ADMIN_POC !== '1' || env.VERCEL || env.CI) {
    throw new Error('Painel experimental autorizado somente para execução local explícita.');
  }

  let url;
  try {
    url = new URL(env.NTC_CMS_ADMIN_DATABASE_URL);
  } catch {
    throw new Error('URL PostgreSQL administrativa ausente ou inválida.');
  }

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.port !== '5432' ||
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
export function isLocalAdminRequest(method, headers, env = process.env) {
  if (env.NTC_CMS_ADMIN_POC !== '1' || env.VERCEL || env.CI) return false;
  if (headers.get('host') !== '127.0.0.1:3200') return false;
  const forwardedHost = headers.get('x-forwarded-host');
  if (forwardedHost && forwardedHost !== '127.0.0.1:3200') return false;
  const origin = headers.get('origin');
  if (origin !== null && origin !== adminOrigin) return false;
  if (headers.get('sec-fetch-site') === 'cross-site') return false;
  return ['GET', 'HEAD', 'OPTIONS'].includes(method) || origin === adminOrigin;
}
