import { getPayload } from 'payload';
import { readAdminEnvironment } from './environment.mjs';

const password = process.env.NTC_CMS_ADMIN_TEST_PASSWORD;
if (
  process.env.NTC_CMS_ADMIN_HTTP_CI !== '1' ||
  process.env.CI !== 'true' ||
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  process.env.RUNNER_OS !== 'Linux' ||
  !/^[a-f0-9]{64}$/.test(password ?? '')
) {
  throw new Error('Fixture de autenticação exclusiva do CI hospedado.');
}
readAdminEnvironment();
const { default: config } = await import('./payload.config.js');
const payload = await getPayload({ config });
try {
  const existing = await payload.find({ collection: 'users', limit: 1, overrideAccess: true });
  if (existing.totalDocs !== 0) throw new Error('Banco administrativo não está vazio.');
  await payload.create({
    collection: 'users',
    data: { email: 'cms-ci@example.invalid', password },
    overrideAccess: true,
  });
} finally {
  await payload.destroy();
}
console.log('OK: conta sintética criada em banco descartável.');
