import { copyFileSync, mkdirSync, existsSync, cpSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = join(root, 'experiments', 'cms-foundation');
const target = join(root, '.local', 'cms-foundation');
const [major, minor, patch] = process.versions.node.split('.').map(Number);

if (major !== 24 || minor < 22 || (minor === 22 && patch < 3)) {
  throw new Error('A PoC exige Node 24.22.3 ou versão posterior da linha 24.');
}
if (existsSync(target)) {
  throw new Error('A pasta local já existe. Preserve o lockfile e as migrações antes de recriar.');
}

for (const name of ['package-lock.json', 'migrations/index.ts']) {
  if (!existsSync(join(source, name))) {
    throw new Error('Artefatos revisados da PoC ausentes: ' + name);
  }
}

mkdirSync(target, { recursive: true });
for (const name of [
  'environment.mts',
  'environment.test.mjs',
  'payload.config.js',
  'smoke.mjs',
  'ci-persistence.mjs',
  'tsconfig.json',
  'tsconfig.payload-contracts.json',
  '.env.example',
]) {
  copyFileSync(join(source, name), join(target, name));
}
// Reproduz também a fronteira fechada usando a instalação fixada do framework.
const identity = join(root, 'experiments', 'cms-identity');
for (const name of [
  'authorization.mjs',
  'payload-authorization.mjs',
  'payload-closed-boundary.mjs',
  'payload-framework.test.mjs',
  'native-identity-boundary.mts',
  'native-access-policy.mts',
  'native-payload-types.mts',
  'native-identity-boundary.test.mjs',
  'native-auth-ci.mjs',
  'native-auth-diagnostics.mts',
  'native-identity-ci.sql',
  'native-bootstrap.mts',
  'native-bootstrap-ci.mjs',
  'native-bootstrap-ci.sql',
  'native-http-boundary.mts',
  'native-http-ci.mjs',
  'native-http-session-ci.mjs',
  'native-session-cookie.mts',
  'native-session-cookie.test.mjs',
  'native-account-transactions.mts',
  'native-account-ci.mjs',
  'native-session-transactions.mts',
  'native-session-ci.mjs',
  'native-mfa-binding-boundary.mts',
  'native-mfa-binding-boundary.test.mjs',
  'native-mfa-binding-ci.sql',
  'native-mfa-binding-ci.mjs',
  'native-totp-envelope.mts',
  'native-totp-envelope.test.mjs',
  'native-totp.mts',
  'native-totp.test.mjs',
  'native-totp-enrollment.mts',
  'native-totp-ci.sql',
  'native-totp-ci.mjs',
  'native-mfa-boundary.mts',
  'native-mfa-ci.sql',
  'native-recovery.mts',
  'native-recovery.test.mjs',
  'native-mfa-service.mts',
  'native-http-mfa-ci.mjs',
  'native-security-events.mts',
  'native-admission.mts',
  'native-security-ci.sql',
  'native-security.test.mjs',
  'native-operational-http-ci.mjs',
  'native-backup-ci.mjs',
  'native-backup-fingerprint.sql',
  'native-backup-quarantine.sql',
]) {
  copyFileSync(join(identity, name), join(target, name));
}
// Modelo de conteúdo candidato; não altera configuração ou migrations históricas.
const content = join(root, 'experiments', 'cms-content');
for (const name of ['editorial-routes.mts', 'content-model.mts', 'content-model.test.mjs', 'content-model-ci.mjs']) {
  copyFileSync(join(content, name), join(target, name));
}
// Composição administrativa fechada, sem modificar o modelo histórico.
const admin = join(root, 'experiments', 'cms-admin');
for (const name of [
  'collection-presentation.mts',
  'admin-content-boundary.mts',
  'admin-content-ci.mjs',
]) {
  copyFileSync(join(admin, name), join(target, name));
}
// A raiz do Next usa a configuração de contratos. As migrations mantêm seu tsconfig.
const nativeNext = join(root, 'experiments', 'cms-native-next');
const nativeNextTarget = join(target, 'native-next');
mkdirSync(nativeNextTarget);
copyFileSync(join(nativeNext, 'tsconfig.template.json'), join(nativeNextTarget, 'tsconfig.json'));
// Manter o caminho relativo da fonte TypeScript na fixture.
mkdirSync(join(target, 'cms-foundation'));
copyFileSync(join(source, 'environment.mts'), join(target, 'cms-foundation', 'environment.mts'));
mkdirSync(join(target, 'cms-content'));
copyFileSync(join(content, 'editorial-routes.mts'), join(target, 'cms-content', 'editorial-routes.mts'));
mkdirSync(join(target, 'cms-identity'));
copyFileSync(join(identity, 'native-access-policy.mts'), join(target, 'cms-identity', 'native-access-policy.mts'));
copyFileSync(join(identity, 'native-security-events.mts'), join(target, 'cms-identity', 'native-security-events.mts'));
for (const name of [
  'next.config.mts',
  'native-next-environment.mts',
  'native-next-environment.test.mjs',
  'native-next-handler.mts',
  'native-admin-session.mts',
  'native-admin-config.mts',
  'native-content-setup-ci.mjs',
  'native-content-read.mts',
  'native-content-read-ci.mjs',
  'native-adoption-preflight.mts',
  'native-adoption-pin.mts',
  'native-consistent-read.mts',
  'native-adoption-digest.mts',
  'native-adoption-provenance.mts',
  'native-sql-numeric-contract.mts',
  'native-dependency-rows.mts',
  'native-dependency-expectation.mts',
  'native-provenance-reader.mts',
  'native-adoption-provenance-ci.mjs',
  'native-import-projection.mts',
  'native-historical-document-reader.mts',
  'native-drafts.mts',
  'native-draft-structure.mts',
  'native-draft-structure-reader.mts',
  'native-draft-structure-writer.mts',
  'native-draft-structure-contract.mts',
  'native-draft-structure-ci.mjs',
  'native-private-media.mts',
  'native-media-upload.mts',
  'native-media-upload-ci.mjs',
  'native-media-rights.mts',
  'native-media-rights-ci.mjs',
  'native-private-media-ci.mjs',
  'native-drafts-ci.sql',
  'native-drafts-ci.mjs',
  'native-next-ci.mjs',
]) {
  copyFileSync(join(nativeNext, name), join(nativeNextTarget, name));
}
for (const name of [
  'environment.mts',
  'native-identity-boundary.mts',
  'native-access-policy.mts',
  'native-auth-diagnostics.mts',
  'collection-presentation.mts',
  'admin-content-boundary.mts',
  'content-model.mts',
  'editorial-routes.mts',
  'native-bootstrap.mts',
  'native-http-boundary.mts',
  'native-session-transactions.mts',
  'native-account-transactions.mts',
  'native-http-session-ci.mjs',
  'native-session-cookie.mts',
  'native-mfa-boundary.mts',
  'native-recovery.mts',
  'native-mfa-service.mts',
  'native-http-mfa-ci.mjs',
  'native-totp-envelope.mts',
  'native-totp.mts',
  'native-totp-enrollment.mts',
  'native-security-events.mts',
  'native-admission.mts',
  'native-operational-http-ci.mjs',
]) {
  copyFileSync(join(target, name), join(nativeNextTarget, name));
}
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-browser.mjs'),
  join(nativeNextTarget, 'cms-native-navigation-browser.mjs'),
);
// Reutilizar a definição e o verificador históricos sem editar o checkout
// de prova. Manter a topologia relativa de imports da revisão de migração.
const migrationTarget = join(nativeNextTarget, 'cms-migration');
mkdirSync(migrationTarget);
mkdirSync(join(nativeNextTarget, 'cms-content'));
copyFileSync(join(content, 'editorial-routes.mts'), join(nativeNextTarget, 'cms-content', 'editorial-routes.mts'));
for (const name of [
  'provenance-proof.mjs', 'payload-contract.mjs', 'institutional-import.mjs',
  'identity-plan.mts', 'import-review.mts', 'persisted-projection.mts',
  'adoption-import-evidence.mts',
]) {
  copyFileSync(join(root, 'experiments', 'cms-migration', name), join(migrationTarget, name));
}
cpSync(join(nativeNext, 'app'), join(nativeNextTarget, 'app'), { recursive: true });
cpSync(join(nativeNext, 'components'), join(nativeNextTarget, 'components'), { recursive: true });
cpSync(join(admin, 'branding'), join(nativeNextTarget, 'branding'), { recursive: true });
copyFileSync(join(source, 'package.template.json'), join(target, 'package.json'));
copyFileSync(join(source, 'package-lock.json'), join(target, 'package-lock.json'));
cpSync(join(source, 'migrations'), join(target, 'migrations'), { recursive: true });
console.log('PoC preparada em .local/cms-foundation. Nenhuma dependência instalada.');
