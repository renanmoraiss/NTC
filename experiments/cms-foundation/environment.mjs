const databaseName = 'ntc_cms_poc';

export function readProbeEnvironment(env = process.env) {
  if (env.NTC_CMS_POC !== '1') {
    throw new Error('Prova de conceito não autorizada: defina NTC_CMS_POC=1.');
  }

  let url;
  try {
    url = new URL(env.NTC_CMS_POC_DATABASE_URL);
  } catch {
    throw new Error('URL PostgreSQL ausente ou inválida.');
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
    throw new Error('Use somente o banco e usuário descartáveis ntc_cms_poc em 127.0.0.1:5432.');
  }

  return { connectionString: url.href };
}
