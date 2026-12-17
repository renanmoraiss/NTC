import { copyFileSync, mkdirSync, existsSync, cpSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = join(root, 'experiments', 'cms-foundation');
const target = join(root, '.local', 'cms-foundation');
const [major, minor, patch] = process.versions.node.split('.').map(Number);

if (
  major !== 24 ||
  minor === undefined ||
  patch === undefined ||
  !Number.isInteger(minor) ||
  !Number.isInteger(patch) ||
  minor < 22 ||
  (minor === 22 && patch < 3)
) {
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
  'authorization.mts',
  'payload-authorization.mts',
  'payload-closed-boundary.mts',
  'payload-framework.test.mjs',
  'native-identity-boundary.mts',
  'native-access-policy.mts',
  'native-payload-types.mts',
  'native-identity-boundary.test.mjs',
  'native-auth-ci.mjs',
  'native-auth-diagnostics.mts',
  'native-identity-ci.sql',
  'native-bootstrap.mjs',
  'native-bootstrap.mts',
  'native-bootstrap-core.mts',
  'native-bootstrap-ci.mjs',
  'native-bootstrap-ci.sql',
  'native-http-boundary.mjs',
  'native-http-config.mts',
  'native-http-adapter.mts',
  'native-http-presentation.mts',
  'native-http-mfa-dispatch.mts',
  'native-http-dispatch-core.mts',
  'native-http-request.mts',
  'native-http-ci.mjs',
  'native-http-session-ci.mjs',
  'native-session-cookie.mts',
  'native-session-cookie.test.mjs',
  'native-account-transactions.mts',
  'native-account-transactions.test.mjs',
  'native-identity-inputs.mts',
  'native-mfa-rows.mts',
  'native-session-execution.mts',
  'native-session-lock.mts',
  'native-session-fixture.mts',
  'native-session-authentication.mts',
  'native-session-persistence.mts',
  'native-session-operations.mts',
  'native-session-adapter.mts',
  'native-factor-writes.mts',
  'native-mfa-session-writes.mts',
  'native-totp-service.mts',
  'native-totp-provisioning.mts',
  'native-mfa-service-core.mts',
  'native-mfa-token.mts',
  'native-account-service.mts',
  'native-session-service.mts',
  'native-account-ci.mjs',
  'native-session-transactions.mjs',
  'native-session-transaction-core.mts',
  'native-session-ci.mjs',
  'native-mfa-binding-boundary.mts',
  'native-mfa-binding-boundary.test.mjs',
  'native-mfa-binding-ci.sql',
  'native-mfa-binding-ci.mjs',
  'native-totp-envelope.mts',
  'native-totp-envelope.test.mjs',
  'native-totp.mjs',
  'native-totp.mts',
  'native-totp-profile.mts',
  'native-totp.test.mjs',
  'native-totp-enrollment.mjs',
  'native-totp-enrollment.mts',
  'native-totp-ci.sql',
  'native-totp-ci.mjs',
  'native-mfa-boundary.mts',
  'native-mfa-ci.sql',
  'native-recovery.mts',
  'native-recovery.test.mjs',
  'native-mfa-service.mjs',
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
for (const name of ['editorial-routes.mts', 'content-model-core.mts', 'content-model.mjs', 'content-model.mts', 'content-model.test.mjs', 'content-model-ci.mjs']) {
  copyFileSync(join(content, name), join(target, name));
}
// Composição administrativa fechada, sem modificar o modelo histórico.
const admin = join(root, 'experiments', 'cms-admin');
for (const name of [
  'collection-presentation.mts',
  'admin-content-boundary.mjs',
  'admin-content-boundary.mts',
  'admin-content-boundary-core.mts',
  'admin-content-ci.mjs',
]) {
  copyFileSync(join(admin, name), join(target, name));
}
// Raiz Next própria: separar a configuração da interface daquela das migrations.
const nativeNext = join(root, 'experiments', 'cms-native-next');
const nativeNextTarget = join(target, 'native-next');
mkdirSync(nativeNextTarget);
// Manter o caminho relativo da fonte TypeScript na fixture.
mkdirSync(join(target, 'cms-content'));
copyFileSync(join(content, 'editorial-routes.mts'), join(target, 'cms-content', 'editorial-routes.mts'));
for (const name of [
  'next.config.mjs',
  'tsconfig.json',
  'native-next-environment.mts',
  'native-next-environment.test.mjs',
  'native-next-handler.mts',
  'native-next-request.mts',
  'native-next-request.test.mjs',
  'native-admin-session.mjs',
  'native-admin-session.mts',
  'native-admin-session-core.mts',
  'native-admin-session-core.test.mjs',
  'native-admin-identity.mts',
  'native-admin-identity.test.mjs',
  'native-admin-session-headers.mts',
  'native-admin-session-headers.test.mjs',
  'native-admin-ui-contract.test.mjs',
  'native-admin-config.mjs',
  'native-admin-config.mts',
  'native-admin-config-core.mts',
  'native-admin-presentation-access.mts',
  'native-admin-presentation-access.test.mjs',
  'native-content-setup-ci.mjs',
  'native-content-read.mts',
  'native-content-read.test.mjs',
  'native-content-read-ci.mjs',
  'native-content-read-http-ci.mts',
  'native-publication-history-fixture-ci.mts',
  'native-adoption-inspection-ci.mts',
  'native-adoption-concurrency-ci.mts',
  'native-content-fixture-ci.mts',
  'native-adoption-preflight.mts',
  'native-adoption-pin.mts',
  'native-consistent-read.mts',
  'native-adoption-digest.mts',
  'native-adoption-provenance.mts',
  'native-historical-adapter-contract.mts',
  'native-adoption-provenance-core.mts',
  'native-sql-numeric-contract.mts',
  'native-dependency-rows.mts',
  'native-dependency-expectation.mts',
  'native-provenance-reader.mts',
  'native-adoption-provenance-ci.mjs',
  'native-import-projection.mts',
  'native-import-projection-core.mts',
  'native-import-sql-reader.mts',
  'native-drafts.mts',
  'native-drafts.test.mjs',
  'native-draft-command.mts',
  'native-draft-history.mts',
  'native-publication-evidence.mts',
  'native-publication-read.mts',
  'native-publication-workflow.mts',
  'native-publication-workflow.test.mjs',
  'native-publication-read.test.mjs',
  'native-draft-history.test.mjs',
  'native-draft-structure.mts',
  'native-draft-structure-reader.mts',
  'native-draft-structure-writer.mts',
  'native-draft-structure-contract.mts',
  'native-draft-structure-ci.mjs',
  'native-private-media.mts',
  'native-private-media.test.mjs',
  'native-media-upload.mjs',
  'native-media-upload.mts',
  'native-media-upload-core.mts',
  'native-media-upload-authority.mts',
  'native-media-upload-ci.mjs',
  'native-media-rights.mts',
  'native-media-rights.test.mjs',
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
  'admin-content-boundary.mjs',
  'admin-content-boundary.mts',
  'admin-content-boundary-core.mts',
  'content-model.mjs',
  'content-model.mts',
  'content-model-core.mts',
  'editorial-routes.mts',
  'native-bootstrap.mjs',
  'native-bootstrap.mts',
  'native-bootstrap-core.mts',
  'native-http-boundary.mjs',
  'native-http-config.mts',
  'native-http-adapter.mts',
  'native-http-presentation.mts',
  'native-http-mfa-dispatch.mts',
  'native-http-dispatch-core.mts',
  'native-http-request.mts',
  'native-session-transactions.mjs',
  'native-session-transaction-core.mts',
  'native-account-transactions.mts',
  'native-identity-inputs.mts',
  'native-mfa-rows.mts',
  'native-session-execution.mts',
  'native-session-lock.mts',
  'native-session-fixture.mts',
  'native-session-authentication.mts',
  'native-session-persistence.mts',
  'native-session-operations.mts',
  'native-session-adapter.mts',
  'native-factor-writes.mts',
  'native-mfa-session-writes.mts',
  'native-totp-service.mts',
  'native-totp-provisioning.mts',
  'native-mfa-service-core.mts',
  'native-mfa-token.mts',
  'native-account-service.mts',
  'native-session-service.mts',
  'native-http-session-ci.mjs',
  'native-session-cookie.mts',
  'native-mfa-boundary.mts',
  'native-recovery.mts',
  'native-mfa-service.mjs',
  'native-mfa-service.mts',
  'native-http-mfa-ci.mjs',
  'native-totp-envelope.mts',
  'native-totp.mjs',
  'native-totp.mts',
  'native-totp-profile.mts',
  'native-totp-enrollment.mjs',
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
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-browser.mts'),
  join(nativeNextTarget, 'cms-native-navigation-browser.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-transport.mts'),
  join(nativeNextTarget, 'cms-native-navigation-transport.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-actions.mts'),
  join(nativeNextTarget, 'cms-native-navigation-actions.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-rights.mts'),
  join(nativeNextTarget, 'cms-native-navigation-rights.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-recovery.mts'),
  join(nativeNextTarget, 'cms-native-navigation-recovery.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-upload.mts'),
  join(nativeNextTarget, 'cms-native-navigation-upload.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-access.mts'),
  join(nativeNextTarget, 'cms-native-navigation-access.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-editor.mts'),
  join(nativeNextTarget, 'cms-native-navigation-editor.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-revisions.mts'),
  join(nativeNextTarget, 'cms-native-navigation-revisions.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-review.mts'),
  join(nativeNextTarget, 'cms-native-navigation-review.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-publication.mts'),
  join(nativeNextTarget, 'cms-native-navigation-publication.mts'),
);
copyFileSync(
  join(root, 'scripts', 'ci', 'cms-native-navigation-history.mts'),
  join(nativeNextTarget, 'cms-native-navigation-history.mts'),
);
// Reutilizar a definição e o verificador históricos sem editar o checkout
// de prova. Manter a topologia relativa de imports da revisão de migração.
const migrationTarget = join(nativeNextTarget, 'cms-migration');
mkdirSync(migrationTarget);
mkdirSync(join(nativeNextTarget, 'cms-content'));
copyFileSync(join(content, 'editorial-routes.mts'), join(nativeNextTarget, 'cms-content', 'editorial-routes.mts'));
for (const name of [
  'adoption-import-evidence.mjs',
  'adoption-import-evidence.mts',
  'canonical-fingerprint.mts',
  'identity-graph.mts',
  'identity-plan-core.mts',
  'identity-plan.mjs',
  'identity-plan.mts',
  'import-review.mjs',
  'import-review.mts',
  'institutional-import.mjs',
  'institutional-import.mts',
  'payload-contract-core.mts',
  'payload-contract-validation.mts',
  'payload-contract.mjs',
  'payload-contract.mts',
  'persisted-projection.mjs',
  'persisted-projection.mts',
  'provenance-proof.mjs',
  'provenance-proof.mts',
]) {
  copyFileSync(join(root, 'experiments', 'cms-migration', name), join(migrationTarget, name));
}
cpSync(join(nativeNext, 'app'), join(nativeNextTarget, 'app'), { recursive: true });
cpSync(
  join(admin, 'app', '(payload)', 'branding'),
  join(nativeNextTarget, 'app', 'ntc-native-admin', 'branding'),
  { recursive: true },
);
copyFileSync(join(source, 'package.template.json'), join(target, 'package.json'));
copyFileSync(join(source, 'package-lock.json'), join(target, 'package-lock.json'));
cpSync(join(source, 'migrations'), join(target, 'migrations'), { recursive: true });
console.log('PoC preparada em .local/cms-foundation. Nenhuma dependência instalada.');
