import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { validateWorkflowSecurity } from './github-actions-guard.mjs';
import { loadContentCollections } from '../../experiments/cms-migration/payload-contract-schema.mjs';
import { buildImportReview } from '../../experiments/cms-migration/import-review.mjs';
import { editorialAliases, fixedApplicationPaths, validEditorialSlug } from '../../experiments/cms-content/editorial-routes.mts';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');

test('aceita somente actions revisadas, token de leitura e checkout sem credenciais', () => {
  assert.deepEqual(validateWorkflowSecurity(workflow), []);
});

test('módulos nativos do CMS passam na verificação de sintaxe antes da persistência', () => {
  const directory = new URL('../../experiments/cms-native-next/', import.meta.url);
  const modules = readdirSync(directory).filter((name) => /\.(mjs|mts)$/.test(name)).sort();
  assert.ok(modules.includes('native-media-rights-ci.mjs'));
  assert.ok(modules.includes('native-drafts-ci.mjs'));
  assert.ok(modules.includes('native-draft-structure-contract.mts'));
  assert.ok(!modules.includes('native-draft-structure-contract.mjs'));
  for (const name of modules) {
    const file = fileURLToPath(new URL(name, directory));
    // Node's --check path can parse .mts as ordinary JS. Strip types explicitly
    // (without transformation), then still check the resulting ESM syntax.
    // The separate mandatory tsc gate checks the original TypeScript.
    if (name.endsWith('.mts')) {
      const source = stripTypeScriptTypes(readFileSync(file, 'utf8'), { mode: 'strip' });
      execFileSync(process.execPath, ['--input-type=module', '--check'], {
        input: source, stdio: 'pipe', timeout: 10000,
      });
    } else {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe', timeout: 10000 });
    }
  }
});

test('contrato editorial aceita catálogo vigente e reserva rotas fixas e aliases históricos', async () => {
  const root = new URL('../../', import.meta.url);
  const catalog = JSON.parse(readFileSync(new URL('web/src/data/site-content.json', root), 'utf8'));
  const historical = JSON.parse(readFileSync(new URL('web/tests/fixtures/route-paths.json', root), 'utf8'));
  const collections = await loadContentCollections();
  const validate = collections.find((collection) => collection.slug === 'entries')
    .fields.find((field) => field.name === 'slug').validate;
  const canonical = new Set(catalog.pages.map((page) => page.localPath));
  assert.equal(canonical.size, 32);
  for (const page of catalog.pages) {
    assert.equal(page.localPath, '/' + page.slug + '/');
    assert.equal(validate(page.slug), true, page.slug);
  }
  const app = new URL('web/src/app/', root);
  const fixed = readdirSync(app, { withFileTypes: true })
    .filter((item) => item.isDirectory() && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.name))
    .filter((item) => ['page.tsx', 'page.ts', 'page.jsx', 'page.js', 'route.ts', 'route.js']
      .some((file) => existsSync(new URL(item.name + '/' + file, app))))
    .map((item) => item.name);
  const aliases = historical.filter((path) => /^\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(path) && !canonical.has(path))
    .map((path) => path.slice(1, -1));
  const namespaces = readdirSync(app, { withFileTypes: true })
    .filter((item) => item.isDirectory() && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.name))
    .map((item) => item.name);
  const occupied = [...new Set([...fixed, ...aliases, ...namespaces, 'images'])];
  assert.deepEqual(
    fixedApplicationPaths.filter((path) => path !== '/').map((path) => path.slice(1, -1)).sort(),
    fixed.filter((slug) => !Object.hasOwn(editorialAliases, slug)).sort(),
  );
  for (const [slug, target] of Object.entries(editorialAliases)) {
    assert.ok(historical.includes('/' + slug + '/'));
    assert.ok(target === '/' || canonical.has(target));
  }
  for (const slug of ['880-2', 'como-solicitar-servicos', 'gestao-da-qualidade']) assert.ok(occupied.includes(slug));
  for (const slug of occupied) {
    assert.notEqual(validate(slug), true, slug);
    assert.equal(validEditorialSlug(slug), false, slug);
    const review = buildImportReview({ pages: [{
      slug, localPath: '/' + slug + '/', title: 'Fixture', kind: 'page',
      date: '2026-01-01', modified: '2026-01-01', categorySlugs: [], forms: [],
    }] }, { labs: [], common: [], software: [] }, {});
    const entry = review.records.find((record) => record.collection === 'entries');
    assert.ok(entry.blockers.includes('invalid-editorial-path'), slug);
  }
});

test('Prettier é informativo e não integra o check obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.doesNotMatch(pkg.scripts.check, /format:check|prettier/);
  assert.equal(pkg.scripts['format:check'], 'node scripts/check-format.mjs');
  assert.match(pkg.scripts.check, /npm run lint && npm run typecheck && npm test/);
  assert.equal(pkg.scripts.typecheck, 'npm run typecheck --workspace web && npm run typecheck:cms --workspace web');
  const webPkg = JSON.parse(readFileSync(new URL('../../web/package.json', import.meta.url), 'utf8'));
  assert.equal(webPkg.scripts['typecheck:cms'], 'tsc --project ../experiments/cms-content/tsconfig.contracts.json');
  const cmsTs = JSON.parse(readFileSync(new URL('../../experiments/cms-content/tsconfig.contracts.json', import.meta.url), 'utf8'));
  for (const key of ['strict', 'noUncheckedIndexedAccess', 'noEmit', 'erasableSyntaxOnly'])
    assert.equal(cmsTs.compilerOptions[key], true);
  assert.equal(cmsTs.compilerOptions.allowJs, false);
  assert.deepEqual(cmsTs.files, [
    'editorial-routes.mts',
    '../cms-admin/environment.mts',
    '../cms-admin/cookie-attributes.mts',
    '../cms-admin/collection-presentation.mts',
    '../cms-identity/authorization.mts',
    '../cms-identity/invitation-token.mts',
    '../cms-identity/totp.mts',
    '../cms-identity/totp-envelope.mts',
    '../cms-identity/mfa-verifier.mts',
    '../cms-identity/mfa-enrollment.mts',
    '../cms-identity/mfa-key-reconciliation.mts',
    '../cms-authority/authority.mts',
    '../cms-authority/mfa-key-provider.mts',
    '../cms-identity/payload-authorization.mts',
    '../cms-identity/payload-closed-boundary.mts',
    '../cms-identity/concurrency-transport.mts',
    '../cms-migration/canonical-fingerprint.mts',
    '../cms-migration/source-resolution.mts',
    '../cms-migration/persistent-identities.mts',
    '../cms-migration/relation-resolution-core.mts', '../cms-native-next/native-draft-structure-contract.mts',
    '../cms-identity/native-session-cookie.mts', '../cms-identity/native-auth-diagnostics.mts',
    '../cms-identity/native-access-policy.mts',
    '../cms-identity/native-identity-boundary.mts', '../cms-identity/native-mfa-boundary.mts',
    '../cms-native-next/native-sql-numeric-contract.mts', '../cms-native-next/native-provenance-reader.mts',
    '../cms-native-next/native-adoption-pin.mts', '../cms-native-next/native-consistent-read.mts',
    '../cms-native-next/native-adoption-digest.mts',
    '../cms-native-next/native-draft-structure-reader.mts',
    '../cms-native-next/native-adoption-preflight.mts',
    '../cms-native-next/native-draft-structure-writer.mts',
    '../cms-native-next/native-draft-structure.mts',
    '../cms-native-next/native-dependency-rows.mts',
    '../cms-native-next/native-dependency-expectation.mts',
    '../cms-native-next/native-adoption-provenance-core.mts',
    '../cms-native-next/native-historical-adapter-contract.mts',
    '../cms-native-next/native-import-sql-reader.mts',
    '../cms-native-next/native-import-projection-core.mts',
    '../cms-identity/native-recovery.mts',
    '../cms-identity/native-security-events.mts',
    '../cms-identity/native-totp-envelope.mts',
    '../cms-identity/native-admission.mts',
    '../cms-identity/native-identity-inputs.mts',
    '../cms-identity/native-mfa-rows.mts',
    '../cms-identity/native-session-execution.mts',
    '../cms-identity/native-factor-writes.mts',
    '../cms-identity/native-mfa-session-writes.mts',
    '../cms-identity/native-totp-service.mts',
    '../cms-identity/native-mfa-service-core.mts',
    '../cms-identity/native-account-service.mts',
    '../cms-identity/native-session-service.mts',
    '../cms-identity/native-mfa-binding-boundary.mts',
    '../cms-foundation/environment.mts',
    '../cms-identity/native-session-lock.mts',
    '../cms-identity/native-http-request.mts',
    '../cms-native-next/native-media-upload-core.mts',
    '../cms-native-next/native-draft-command.mts',
    '../cms-native-next/native-publication-evidence.mts',
  ]);
  const advisory = [
    '      - name: Prettier (informativo)',
    '        run: npm run format:check',
    '        continue-on-error: true',
    '        timeout-minutes: 1',
  ].join('\n');
  assert.ok(workflow.includes(advisory));
  assert.equal(workflow.match(/continue-on-error:/g)?.length, 1);
  assert.equal(workflow.match(/npm run format:check/g)?.length, 1);
  assert.equal(workflow.match(/^      - run: npm run check$/gm)?.length, 2);
  assert.ok(workflow.indexOf(advisory) > workflow.indexOf('      - run: npm run test:e2e'));
  assert.ok(workflow.indexOf(advisory) < workflow.indexOf('  windows-e2e:'));
});

test('instalação Chromium Linux isola fontes APT sem dispensar instalação ou assinaturas', () => {
  const script = readFileSync(new URL('../ci/install-chromium-linux.sh', import.meta.url), 'utf8');
  assert.equal(workflow.match(/^      - run: bash (?:\.\.\/)?scripts\/ci\/install-chromium-linux\.sh$/gm)?.length, 3);
  assert.doesNotMatch(workflow, /playwright install --with-deps/);
  assert.match(workflow, /^      - run: npx playwright install chromium$/m);
  assert.match(script, /set -euo pipefail/);
  assert.match(script, /GITHUB_ACTIONS/);
  assert.match(script, /RUNNER_OS/);
  assert.match(script, /\/etc\/apt\/sources\.list\.d\/ubuntu\.sources/);
  assert.match(script, /Dir::Etc::sourcelist/);
  assert.match(script, /Dir::Etc::sourceparts/);
  assert.match(script, /apt-config shell/);
  assert.match(script, /trap cleanup EXIT/);
  assert.match(script, /sudo -n rm -f -- "\$apt_override" \|\| status=1/);
  assert.match(script, /^npx playwright install --with-deps chromium$/m);
  assert.doesNotMatch(script, /AllowInsecureRepositories|AllowUnauthenticated|allow-unauthenticated|trusted=yes|Verify-Peer|\bapt-key\b/);
});

test('todos os jobs Linux usam a mesma versão LTS explícita do Ubuntu', () => {
  assert.equal(workflow.match(/^    runs-on: ubuntu-24\.04$/gm)?.length, 5);
  assert.equal(workflow.match(/^    runs-on: windows-latest$/gm)?.length, 1);
  assert.doesNotMatch(workflow, /^    runs-on: ubuntu-latest$/m);
});

test('não executa CI duplicado em pushes de branches com PR aberto', () => {
  assert.match(workflow, /^  push:\n    branches: \[main\]$/m);
  assert.match(workflow, /^  pull_request:$/m);
});

test('bloqueia referência mutável como tag v7', () => {
  const changed = workflow.replace(
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/checkout@v7',
  );
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('bloqueia action desconhecida mesmo com SHA completo', () => {
  const changed = workflow.replace(
    'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
    'unknown/action@949feb2413d6458794dcd2491c4babbbce0c15c1',
  );
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('bloqueia token com permissão de escrita', () => {
  const changed = workflow.replace('  contents: read', '  contents: write');
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('bloqueia checkout que persiste credenciais', () => {
  const changed = workflow.replaceAll('          persist-credentials: false\n', '');
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('bloqueia triggers privilegiados', () => {
  const changed = workflow.replace(
    '  pull_request:\n',
    '  pull_request:\n  pull_request_target:\n',
  );
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('regressão de navegador não mascara falhas com retries automáticos', () => {
  const config = readFileSync(new URL('../../web/playwright.config.ts', import.meta.url), 'utf8');
  assert.match(config, /^  retries: 0,$/m);
  assert.equal(workflow.match(/^      - run: npm run test:e2e$/gm)?.length, 2);
});

test('preserva evidência Windows da suíte principal antes de repetir Parceiros', () => {
  const start = workflow.indexOf('  windows-e2e:');
  const end = workflow.indexOf('  cms-foundation:');
  assert.ok(start >= 0 && end > start);
  const windows = workflow.slice(start, end);
  const suite = windows.indexOf('- run: npm run test:e2e');
  const primary = windows.indexOf('name: browser-evidence-windows\n');
  const repeat = windows.indexOf('id: partner-repeat');
  const secondary = windows.indexOf('name: browser-evidence-windows-partners\n');
  assert.ok(suite >= 0 && primary > suite && repeat > primary && secondary > repeat);
  assert.match(windows, /--repeat-each=5/);
});

test('infraestrutura PostgreSQL roda somente em job hospedado com timeout', () => {
  const job = workflow.slice(workflow.indexOf('  postgres-infrastructure:'));
  assert.match(job, /^    runs-on: ubuntu-24\.04$/m);
  assert.match(job, /^    timeout-minutes: 10$/m);
  assert.match(job, /NTC_POSTGRES_CI: '1'/);
  assert.match(job, /NTC_POSTGRES_CI=0 bash scripts\/ci\/postgres-infrastructure.sh/);
});

test('infraestrutura PostgreSQL usa imagem fixada e rede isolada', () => {
  const script = readFileSync(new URL('../ci/postgres-infrastructure.sh', import.meta.url), 'utf8');
  assert.match(script, /postgres:18\.7-alpine3\.25@sha256:[a-f0-9]{64}'/);
  assert.match(script, /--network none/);
  assert.match(script, /--host unix:\/\/\/var\/run\/docker\.sock/);
  assert.match(script, /docker_cmd rm -fv "\$container"/);
  assert.match(script, /--auth-host=scram-sha-256/);
});

test('CI executa as vinte rotinas SQL na ordem e role esperadas', () => {
  const script = readFileSync(new URL('../ci/postgres-infrastructure.sh', import.meta.url), 'utf8');
  const expected = [
    'run_sql_file "$database" 001_identity.sql 0',
    'run_sql_file "$database" 001_identity_test.sql 9',
    'run_sql_file "$database" 002_invitations.sql 0',
    'run_sql_file "$database" 002_invitations_test.sql 7',
    'run_sql_file postgres 003_privileges.sql 1',
    'run_sql_file postgres 003_privileges_test.sql 6',
    'run_sql_file "$database" 004_totp_factors.sql 0',
    'run_sql_file "$database" 004_totp_factors_test.sql 6',
    'run_sql_file "$database" 005_mfa_challenges.sql 0',
    'run_sql_file "$database" 005_mfa_challenges_test.sql 6',
    'run_sql_file postgres 006_mfa_capabilities.sql 1',
    'run_sql_file postgres 006_mfa_capabilities_test.sql 7',
    'run_sql_file "$database" 007_mfa_key_registry.sql 0',
    'run_sql_file "$database" 007_mfa_key_registry_test.sql 6',
    'run_sql_file "$database" 008_mfa_enrollment.sql 0',
    'run_sql_file "$database" 008_mfa_enrollment_test.sql 6',
    'run_sql_file "$database" 009_mfa_key_recovery.sql 0',
    'run_sql_file "$database" 009_mfa_key_recovery_test.sql 6',
    'run_sql_file "$database" 010_mfa_keyed_verification.sql 0',
    'run_sql_file "$database" 010_mfa_keyed_verification_test.sql 4',
  ];
  let previous = -1;
  for (const step of expected) {
    const position = script.indexOf(step);
    assert.ok(position > previous, step);
    previous = position;
  }
  assert.match(script, /-f - < "\$sql_dir\/\$file"/);
});

test('CI exige SQLSTATE específico nas rejeições de migrations', () => {
  const script = readFileSync(new URL('../ci/postgres-infrastructure.sh', import.meta.url), 'utf8');
  assert.equal(script.match(/^reject_sql_file /gm)?.length, 30);
  for (const state of ['42P06', '42P07', '42710', '42701', '42723']) {
    assert.match(script, new RegExp('^reject_sql_file .* ' + state + '$', 'm'));
  }
  assert.match(script, /-v VERBOSITY=verbose/);
  assert.match(script, /ERROR:  \$state:/);
  assert.equal(script.match(/^verify_empty (?:00[123456789]|010)$/gm)?.length, 10);
});

test('CI exige a suíte concorrente completa após as migrations', () => {
  const script = readFileSync(new URL('../ci/postgres-infrastructure.sh', import.meta.url), 'utf8');
  assert.ok(script.indexOf('verify_empty 010') < script.indexOf('--ci-poc "$container"'));
  assert.match(script, /20\/20 cenários concorrentes aprovados/);
  assert.match(script, /23\/23 cenários concorrentes aprovados/);
  assert.match(script, /25\/25 cenários concorrentes aprovados/);
  assert.match(script, /27\/27 cenários concorrentes aprovados/);
  assert.match(script, /verify_empty concurrency/);
  assert.match(script, /^mark mfa-verifier$/m);
  assert.match(script, /^mark mfa-enrollment-service$/m);
  assert.match(script, /^mark mfa-key-reconciliation$/m);
  assert.match(script, /^mark authority-metadata$/m);
  assert.match(script, /^mark authority-restart$/m);
  assert.match(script, /^mark authority-capabilities$/m);
  assert.match(script, /^mark authority-login-denials$/m);
  assert.match(script, /^mark authority-adapter$/m);
  assert.match(script, /^mark authority-provider$/m);
  assert.match(script, /^mark authority-mfa-service$/m);
  assert.match(script, /^mark authority-provider-operations$/m);
  assert.match(script, /docker_cmd restart --time 10/);
  assert.match(workflow, /node --test experiments\/cms-identity\/concurrency-transport.test.mjs/);
});

test('relatório PostgreSQL é gerado e publicado mesmo quando a execução falha', () => {
  const job = workflow.slice(workflow.indexOf('  postgres-infrastructure:'));
  assert.match(job, /id: postgres-execution/);
  assert.match(job, /if: always\(\)\n        run: node scripts\/ci\/postgres-evidence.mjs/);
  assert.match(job, /NTC_POSTGRES_OUTCOME: \$\{\{ steps.postgres-execution.outcome \}\}/);
  assert.match(job, /if: always\(\)\n        with:\n          name: postgres-evidence/);
  assert.match(job, /ntc-postgres-report\/report.json/);
  assert.match(job, /ntc-postgres-report\/report.md/);
  assert.match(job, /if-no-files-found: error/);
});

test('gate final depende de todos os jobs e não ignora falhas', () => {
  const gate = workflow.slice(workflow.indexOf('  mandatory-quality-gate:'));
  assert.match(gate, /if: \$\{\{ always\(\) \}\}/);
  assert.ok(
    gate.includes(
      'needs: [quality, windows-e2e, cms-foundation, postgres-infrastructure, cms-admin-http]',
    ),
  );
  assert.match(gate, /run: node scripts\/ci\/mandatory-quality-gate.mjs/);
  for (const name of [
    'quality',
    'windows-e2e',
    'cms-foundation',
    'postgres-infrastructure',
    'cms-admin-http',
  ]) {
    assert.ok(gate.includes('needs.' + name + '.result'));
  }
  assert.deepEqual(gate.match(/needs\.[a-z0-9-]+\.outputs\.[a-z0-9-]+/g)?.sort(), [
    'needs.cms-admin-http.outputs.http-id',
    'needs.cms-foundation.outputs.persistence-id',
    'needs.postgres-infrastructure.outputs.evidence-id',
    'needs.quality.outputs.evidence-id',
    'needs.windows-e2e.outputs.about-id',
    'needs.windows-e2e.outputs.evidence-id',
    'needs.windows-e2e.outputs.partners-id',
  ]);
  assert.doesNotMatch(gate, /continue-on-error/);
});

test('verificação de conteúdo PostgreSQL antecede a publicação', () => {
  const job = workflow.slice(workflow.indexOf('  postgres-infrastructure:'));
  const generate = job.indexOf('run: node scripts/ci/postgres-evidence.mjs');
  const verify = job.indexOf('run: node scripts/ci/verify-postgres-evidence.mjs');
  const upload = job.indexOf('id: postgres-evidence');
  assert.ok(generate >= 0 && verify > generate && upload > verify);
});

test('repete Quem Somos no Windows e preserva os relatórios anteriores', () => {
  const windows = workflow.slice(
    workflow.indexOf('  windows-e2e:'),
    workflow.indexOf('  cms-foundation:'),
  );
  const partners = windows.indexOf('name: browser-evidence-windows-partners');
  const repeat = windows.indexOf('id: about-repeat');
  const evidence = windows.indexOf('name: browser-evidence-windows-about');
  assert.ok(partners >= 0 && repeat > partners && evidence > repeat);
  assert.match(windows, /--grep "aba Quem Somos abre" --repeat-each=5/);
  assert.match(windows, /if-no-files-found: error/);
});

test('persistência do CMS preserva guard, migrations e isolamento de loopback', () => {
  const script = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  assert.match(script, /--publish 127\.0\.0\.1:5432:5432/);
  assert.match(script, /docker_cmd rm -fv "\$container"/);
  assert.equal(script.match(/^timeout 90s npm run migrate$/gm)?.length, 2);
  assert.equal(script.match(/^timeout 90s node smoke.mjs$/gm)?.length, 2);
  for (const stage of ['create', 'update', 'delete']) {
    assert.ok(script.includes('timeout 90s node ci-persistence.mjs ' + stage));
  }
  assert.doesNotMatch(script, /migrate:(?:fresh|reset|down)/);
});

test('CMS exige execução real e publica evidência separada', () => {
  const cms = workflow.slice(
    workflow.indexOf('  cms-foundation:'),
    workflow.indexOf('  postgres-infrastructure:'),
  );
  assert.match(cms, /NTC_CMS_PERSISTENCE_CI=0 bash scripts\/ci\/cms-persistence.sh/);
  assert.match(cms, /run: bash scripts\/ci\/cms-persistence.sh/);
  assert.match(cms, /NTC_CMS_PERSISTENCE_CI: '1'/);
  assert.match(cms, /name: cms-persistence-evidence/);
  assert.match(cms, /if-no-files-found: error/);
});

test('painel HTTP usa job hospedado, instalação estrita e evidência obrigatória', () => {
  const job = workflow.slice(
    workflow.indexOf('  cms-admin-http:'),
    workflow.indexOf('  mandatory-quality-gate:'),
  );
  assert.match(job, /runs-on: ubuntu-24\.04/);
  assert.match(job, /node scripts\/prepare-cms-admin.mjs/);
  assert.match(job, /- run: npm ci\n/);
  assert.match(job, /- run: bash scripts\/ci\/install-chromium-linux\.sh/);
  assert.match(job, /--strict-allow-scripts --workspaces=false/);
  assert.match(job, /npm audit --audit-level=info/);
  assert.match(job, /NTC_CMS_ADMIN_HTTP_CI=0 bash scripts\/ci\/cms-admin-http.sh/);
  assert.match(job, /NTC_CMS_ADMIN_HTTP_CI: '1'/);
  assert.match(job, /name: cms-admin-http-evidence/);
  assert.match(job, /if-no-files-found: error/);
});

test('painel HTTP preserva smoke original, loopback, autenticação e cleanup', () => {
  const script = readFileSync(new URL('../ci/cms-admin-http.sh', import.meta.url), 'utf8');
  assert.match(script, /--publish 127\.0\.0\.1:5432:5432/);
  assert.match(script, /ntc_cms_admin_poc/);
  assert.match(script, /setsid node start-admin.mjs/);
  assert.match(script, /timeout 300s node --test http-smoke.mjs/);
  assert.match(script, /timeout 300s node ci-auth-smoke.mjs/);
  assert.match(script, /docker_cmd rm -fv "\$container"/);
  assert.doesNotMatch(script, /migrate:(?:fresh|reset|down)/);
});

test('política consolidada registra todos os jobs e artefatos atuais', () => {
  const policy = readFileSync(
    new URL('../../docs/architecture/engineering-ci.md', import.meta.url),
    'utf8',
  );
  const jobIds = workflow.match(/^  [a-z0-9-]+:\n(?=    (?:name|outputs|runs-on):)/gm) ?? [];
  const names = workflow.match(/^    name: .+$/gm) ?? [];
  const artifacts =
    workflow.match(/^          name: (?:browser-evidence|postgres-evidence|cms-).*$/gm) ?? [];
  assert.equal(jobIds.length, 6);
  assert.equal(names.length, 5);
  assert.equal(artifacts.length, 7);
  assert.ok(policy.includes('| quality '));
  for (const name of names) {
    assert.ok(policy.includes('| ' + name.trim().slice(6) + ' '));
  }
  for (const artifact of artifacts) {
    assert.ok(policy.includes('- ' + artifact.trim().slice(6) + ':'));
  }
});

test('composição administrativa sucede a prova de conteúdo e precede o descarte', () => {
  const script = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  const model = script.lastIndexOf('timeout 90s node content-model-ci.mjs');
  const presentation = script.indexOf('timeout 90s node admin-content-ci.mjs');
  const discard = script.indexOf('DROP DATABASE ntc_cms_model_poc');
  assert.ok(model >= 0 && presentation > model && discard > presentation);
  assert.equal(script.match(/timeout 90s node admin-content-ci\.mjs/g)?.length, 2);
  const proof = readFileSync(
    new URL('../../experiments/cms-admin/admin-content-ci.mjs', import.meta.url),
    'utf8',
  );
  assert.match(proof, /url\.pathname = '\/ntc_cms_model_poc'/);
  assert.match(proof, /default_transaction_read_only=on/);
  assert.match(proof, /push: false/);
  assert.match(proof, /config\.admin\.disable, true/);
  assert.match(proof, /config\.graphQL\.disable, true/);
});

test('prova Next de navegação usa Chromium fixado sem alterar o gate', () => {
  const cms = workflow.slice(
    workflow.indexOf('  cms-foundation:'),
    workflow.indexOf('  postgres-infrastructure:'),
  );
  assert.match(cms, /- run: npm ci\n/);
  assert.match(cms, /- run: bash scripts\/ci\/install-chromium-linux\.sh/);
  const proof = readFileSync(
    new URL('../../experiments/cms-native-next/native-next-ci.mjs', import.meta.url),
    'utf8',
  );
  assert.match(
    proof,
    /verifyNavigation: \(sessions\) => proveNativeContent\(\{ request, sessions, authority: payload \}\)/,
  );
});

test('avaliação interativa está restrita ao Docker local', () => {
  const script = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  const browser = readFileSync(
    new URL('../ci/cms-native-navigation-browser.mjs', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(workflow, /NTC_CMS_NAVIGATION_REVIEW/);
  assert.match(script, /"\$local_mode" == 1 && "\$NTC_CMS_NAVIGATION_REVIEW" == 1/);
  assert.match(script, /timeout 900s node native-next\/native-next-ci\.mjs/);
  assert.match(script, /timeout 300s node native-next\/native-next-ci\.mjs/);
  assert.match(browser, /!isLocalPersistenceAllowed\(\)/);
  assert.match(browser, /headless: !review/);
  assert.match(browser, /AbortSignal\.timeout\(300000\)/);
});

test('fixture integrada protege a migration histórica e restringe a consulta', () => {
  const script = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  const history = script.indexOf('ALTER DATABASE ntc_cms_poc RENAME TO ntc_cms_history_poc');
  const schema = script.indexOf('node native-next/native-content-setup-ci.mjs schema');
  const bootstrap = script.indexOf('node native-next/native-content-setup-ci.mjs bootstrap');
  assert.ok(history >= 0 && schema > history && bootstrap > schema);
  assert.match(
    script,
    /history_sql -c "SELECT count\(\*\) = 1 AND bool_and\(name = '20261203_215050_foundation'/,
  );
  const reader = readFileSync(
    new URL('../../experiments/cms-native-next/native-content-read.mts', import.meta.url),
    'utf8',
  );
  assert.match(reader, /tables\.has\(data\.collection\)/);
  assert.match(reader, /owner_id = \$2/);
  assert.match(reader, /LIMIT \$4 FOR SHARE/);
  const boundary = readFileSync(
    new URL('../../experiments/cms-identity/native-http-boundary.mjs', import.meta.url),
    'utf8',
  );
  const preflight = readFileSync(new URL('../../experiments/cms-identity/native-http-request.mts', import.meta.url), 'utf8');
  assert.match(preflight, /content && !contentReader/);
  assert.match(boundary, /withValidatedNativeHttpRequest\(\s*request,/);
  const dispatch = readFileSync(new URL('../../experiments/cms-identity/native-http-dispatch-core.mts', import.meta.url), 'utf8');
  assert.match(dispatch, /mfa\.authorize\(token, 'admin\.access', undefined, \(client, actor\)/);
});

test('escrita editorial exige fixture integrada, versão e auditoria transacional', () => {
  const script = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  const writer = readFileSync(
    new URL('../../experiments/cms-native-next/native-drafts.mts', import.meta.url),
    'utf8',
  );
  const boundary = readFileSync(
    new URL('../../experiments/cms-identity/native-http-boundary.mjs', import.meta.url),
    'utf8',
  );
  const setup = script.indexOf('admin_sql < native-next/native-drafts-ci.sql');
  const integrated = script.indexOf('export NTC_CMS_INTEGRATED_FIXTURE=1');
  assert.ok(integrated >= 0 && setup > integrated);
  assert.match(writer, /ON CONFLICT \(slug\) DO NOTHING/);
  assert.match(writer, /row\.revision !== data\.revision/);
  assert.match(writer, /FOR UPDATE OF e, h, v/);
  assert.match(writer, /await auditSecurity\(client, 'draft\.update'/);
  assert.match(writer, /await auditSecurity\(client, 'draft\.restore'/);
  assert.match(writer, /await auditSecurity\(client, 'draft\.submit'/);
  const preflight = readFileSync(new URL('../../experiments/cms-identity/native-http-request.mts', import.meta.url), 'utf8');
  assert.match(preflight, /draft && !draftWriter/);
  assert.match(boundary, /withValidatedNativeHttpRequest\(\s*request,/);
  const dispatch = readFileSync(new URL('../../experiments/cms-identity/native-http-dispatch-core.mts', import.meta.url), 'utf8');
  const draftStart = dispatch.indexOf('if (draft) {');
  const draftEnd = dispatch.indexOf('if (content) {', draftStart);
  assert.ok(draftStart >= 0 && draftEnd > draftStart);
  const draftBoundary = dispatch.slice(draftStart, draftEnd);
  assert.match(draftBoundary, /mfa\.authorize\(token, action, undefined, \(client, actor, session\)/);
  assert.match(draftBoundary, /const expected = request\.headers\.get\('x-ntc-draft-session'\)/);
  assert.match(draftBoundary, /draftSessionBinding\(\s*options\.admissionKey,\s*options\.scope,\s*actor,\s*session\)/);
  const mismatch = draftBoundary.indexOf('!matchesDraftSession(expected, binding)');
  const refusal = draftBoundary.indexOf("return { status: 403, body: { error: 'forbidden' } }", mismatch);
  const execute = draftBoundary.indexOf('return service.run(client, actor, data)');
  assert.ok(mismatch >= 0 && refusal > mismatch && execute > refusal);
});

test('auditoria editorial é conferida uma única vez no banco integrado, antes do descarte', () => {
  const script = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  const historical = script.indexOf('timeout 90s node native-http-ci.mjs');
  const historicalEnd = script.indexOf(
    "admin_sql -c 'DROP SCHEMA ntc_security CASCADE'",
    historical,
  );
  const integrated = script.indexOf('export NTC_CMS_INTEGRATED_FIXTURE=1');
  const setup = script.indexOf('admin_sql < native-next/native-drafts-ci.sql');
  const next = script.indexOf('timeout 300s node native-next/native-next-ci.mjs');
  const cleanup = script.indexOf("admin_sql -c 'DROP SCHEMA ntc_security CASCADE'", setup);
  assert.ok(historical >= 0 && historicalEnd > historical && integrated > historicalEnd);
  assert.ok(setup > integrated && next > setup && cleanup > next);
  for (const check of [
    "action = 'draft.create' AND outcome = 'accepted'",
    "action = 'draft.update' AND outcome = 'accepted'",
    "action = 'draft.restore' AND outcome = 'accepted'",
    "action = 'draft.repair' AND outcome = 'accepted'",
    "action = 'content.publish' AND outcome = 'accepted'",
    "action = 'content.unpublish' AND outcome = 'accepted'",
    "action = 'draft.submit' AND outcome = 'accepted'",
    "action = 'review.approve' AND outcome = 'accepted'",
    "action = 'review.reject' AND outcome = 'accepted'",
    "action = 'review.return' AND outcome = 'accepted'",
    "action = 'media.ingest' AND outcome = 'accepted'",
    "action = 'media.authorize' AND outcome = 'accepted'",
    "action = 'media.revoke' AND outcome = 'accepted'",
    'SELECT count(*) FROM ntc_security.media_rights_decisions',
    "'ntc_security.media_rights_decisions','UPDATE,DELETE,TRUNCATE'",
    'SELECT count(*) FROM ntc_security.media_blobs',
    "'ntc_security.media_blobs','UPDATE,DELETE,TRUNCATE'",
    'SELECT count(*) FROM ntc_security.draft_heads',
    "'ntc_security.draft_heads','DELETE,TRUNCATE'",
  ]) {
    const index = script.indexOf(check);
    assert.ok(index > next && index < cleanup, check);
    assert.equal(script.lastIndexOf(check), index, check);
  }
});

test('upload privado tem transporte exclusivo e revalidação antes da escrita', () => {
  const handler = readFileSync(
    new URL('../../experiments/cms-native-next/native-next-handler.mts', import.meta.url),
    'utf8',
  );
  const upload = readFileSync(
    new URL('../../experiments/cms-native-next/native-media-upload.mjs', import.meta.url),
    'utf8',
  );
  const transport = readFileSync(new URL('../../experiments/cms-native-next/native-next-request.mts', import.meta.url), 'utf8');
  const branch = transport.indexOf('if (upload) {');
  const jsonLimit = transport.indexOf('Number(length) > limit');
  assert.ok(branch > transport.indexOf("headers.get('origin') !== origin"));
  assert.ok(jsonLimit > branch);
  assert.ok(handler.indexOf('await prepareNativeNextRequest(request') < handler.indexOf('dispatchPrivateUpload(prepared.request'));
  assert.ok(handler.indexOf('if (!prepared.ok) return prepared.response') < handler.indexOf('dispatchPrivateUpload(prepared.request'));
  assert.match(upload, /NTC_CMS_INTEGRATED_FIXTURE === '1'/);
  assert.ok(upload.includes('return runPrivateUpload(request,'));
  assert.ok(upload.includes('return createNativeUploadAuthority({'));
  assert.ok(upload.includes('admitNativeHttp(payload, mfaContext.admissionKey)'));
  assert.ok(upload.includes("check: (token) => mfa.authorize(token, 'media.ingest')"));
  assert.ok(upload.includes("store: (token, input) => mfa.authorize(token, 'media.ingest', undefined"));
  assert.ok(upload.includes('ingestPrivateMedia(client, actor, input)'));
  const core = readFileSync(new URL('../../experiments/cms-native-next/native-media-upload-core.mts', import.meta.url), 'utf8');
  assert.match(core, /application\/octet-stream/);
  assert.match(core, /activeUploads >= 2/);
  const admission = core.indexOf('admitted = (await deps.admit(payload)) === true');
  const preflight = core.indexOf('(await authority.check(token)) !== true');
  const body = core.indexOf('await readBoundedBody(request');
  const commit = core.indexOf('await authority.store(token');
  assert.ok(admission >= 0 && preflight > admission && body > preflight && commit > body);
  assert.ok(core.includes("request.signal.addEventListener('abort', onAbort, { once: true })"));
  assert.ok(core.includes("request.signal.removeEventListener('abort', onAbort)"));
  const cancelled = core.indexOf('if (!bytes || request.signal.aborted)', body);
  assert.ok(cancelled > body && commit > cancelled);
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-media-upload-cancellation.test.mjs'));

});

test('fixture de direitos conserva expressão documental completa e ancorada', () => {
  const sql = readFileSync(
    new URL('../../experiments/cms-native-next/native-drafts-ci.sql', import.meta.url),
    'utf8',
  );
  const pattern = "'^[A-Za-z0-9][A-Za-z0-9._-]{2,119}$'";
  const constraint = 'evidence varchar(120) NOT NULL CHECK (evidence ~ ' + pattern + '),';
  assert.ok(sql.includes(constraint));
  assert.equal(sql.split(constraint).length, 2);
  assert.equal(sql.split('COMMIT;').length, 2);
});

test('contratos oficiais do Payload exigem instalação fixada e typecheck em Linux e Windows', () => {
  const webPkg = JSON.parse(readFileSync(new URL('../../web/package.json', import.meta.url), 'utf8'));
  assert.equal(webPkg.scripts['typecheck:cms:payload'], 'tsc --project ../.local/cms-foundation/tsconfig.payload-contracts.json');
  const config = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/tsconfig.payload-contracts.json', import.meta.url), 'utf8'));
  for (const key of ['strict', 'noUncheckedIndexedAccess', 'noEmit', 'erasableSyntaxOnly', 'allowImportingTsExtensions'])
    assert.equal(config.compilerOptions[key], true);
  assert.equal(config.compilerOptions.allowJs, false);
  assert.equal(config.compilerOptions.moduleResolution, 'NodeNext');
  assert.equal(Object.hasOwn(config.compilerOptions, 'paths'), false);
  assert.deepEqual(config.files, ['native-payload-types.mts', 'native-account-transactions.mts', 'native-next/native-content-read.mts', 'native-next/native-media-rights.mts', 'native-next/native-private-media.mts', 'native-next/native-draft-history.mts', 'native-next/native-publication-read.mts', 'native-next/native-publication-workflow.mts', 'native-next/native-drafts.mts', 'native-next/native-next-environment.mts', 'native-next/native-admin-session-headers.mts', 'native-next/app/admin-read-contract.mts', 'native-next/native-next-request.mts', 'native-next/native-admin-identity.mts', 'native-next/native-admin-session-core.mts', 'native-next/native-media-upload-authority.mts', 'native-next/native-admin-presentation-access.mts']);
  assert.deepEqual(config.compilerOptions.types, ['node']);
  const proof = readFileSync(new URL('../../experiments/cms-identity/native-payload-types.mts', import.meta.url), 'utf8');
  assert.match(proof, /import type \{ buildConfig, CollectionConfig \} from 'payload'/);
  assert.match(proof, /Assert<Assignable<Identity, IdentityInput>>/);
  assert.match(proof, /Assert<Assignable<Mfa, IdentityInput>>/);
  assert.match(proof, /Assert<Not<Assignable<InvalidField, CollectionConfig\['fields'\]\[number\]>>>/);
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'tsconfig.payload-contracts.json'"));
  assert.ok(prepare.includes("'native-payload-types.mts'"));
  const install = '- run: npm ci --engine-strict --strict-peer-deps --strict-allow-scripts --workspaces=false\n        working-directory: .local/cms-foundation';
  const check = '- name: Verificar contratos TypeScript com tipos oficiais do Payload\n        run: npm run typecheck:cms:payload --workspace web';
  for (const [first, last] of [['windows-e2e', 'cms-foundation'], ['cms-foundation', 'postgres-infrastructure']]) {
    const job = workflow.slice(workflow.indexOf('  ' + first + ':'), workflow.indexOf('  ' + last + ':'));
    assert.ok(job.includes(install + '\n      ' + check));
    assert.ok(job.indexOf('node scripts/prepare-cms-foundation.mjs') < job.indexOf(install));
    assert.equal(job.split(check).length, 2);
  }
});


test('contrato numeric SQL integra typecheck, teste obrigatório e preparação da foundation', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-sql-numeric-contract.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-sql-numeric-contract.mts'"));
  const provenance = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-provenance.mts', import.meta.url), 'utf8');
  const dependencyRows = readFileSync(new URL('../../experiments/cms-native-next/native-dependency-rows.mts', import.meta.url), 'utf8');
  assert.match(dependencyRows, /import \{ parseSqlPositiveSafeInteger \} from '\.\/native-sql-numeric-contract\.mts'/);
  const provenanceCore = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-provenance-core.mts', import.meta.url), 'utf8');
  assert.ok(provenanceCore.includes("from './native-dependency-rows.mts'"));
  assert.ok(provenance.includes("from './native-adoption-provenance-core.mts'"));
  const reader = readFileSync(new URL('../../experiments/cms-native-next/native-provenance-reader.mts', import.meta.url), 'utf8');
  assert.ok(reader.includes('validReferenceId(documentId)'));
  assert.ok(provenance.includes("export { readAdoptionProvenanceRows } from './native-provenance-reader.mts'"));
  assert.ok(prepare.includes("'native-provenance-reader.mts'"));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-provenance-reader.test.mjs'));
});


test('pin de adoção tipado integra preparação e verificação obrigatória', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-adoption-pin.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-adoption-pin.mts'"));
  const preflight = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-preflight.mts', import.meta.url), 'utf8');
  assert.ok(preflight.includes('const expected = parseAdoptionEvidencePin(pin);'));
  assert.ok(preflight.includes("if (!expected) return denied('invalid-pin');"));
  assert.ok(preflight.indexOf('const expected = parseAdoptionEvidencePin(pin);') < preflight.indexOf('await hasConsistentReadSnapshot(client)'));
});


test('snapshot consistente usa contrato tipado único nos três leitores históricos', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-consistent-read.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-consistent-read.mts'"));
  for (const name of ['native-provenance-reader.mts', 'native-adoption-preflight.mts', 'native-import-projection-core.mts']) {
    const source = readFileSync(new URL('../../experiments/cms-native-next/' + name, import.meta.url), 'utf8');
    assert.ok(source.includes("import { hasConsistentReadSnapshot } from './native-consistent-read.mts'"));
    assert.equal(source.split('await hasConsistentReadSnapshot(client)').length, 2);
    assert.ok(!source.includes("current_setting('transaction_isolation')"));
  }
});


test('digest de adoção usa implementação tipada única e mantém a prova obrigatória', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-adoption-digest.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-adoption-digest.mts'"));
  const preflight = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-preflight.mts', import.meta.url), 'utf8');
  assert.ok(preflight.includes("import { compareAdoptionDigests } from './native-adoption-digest.mts'"));
  assert.ok(preflight.includes('evidence = await compareAdoptionDigests(client, id, version.id,'));
  assert.ok(!preflight.includes('sha256(convert_to'));
});


test('leitura editorial SQL usa contrato TypeScript único e mantém a prova obrigatória', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-draft-structure-reader.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-draft-structure-reader.mts'"));
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-draft-structure.mts', import.meta.url), 'utf8');
  const writer = readFileSync(new URL('../../experiments/cms-native-next/native-draft-structure-writer.mts', import.meta.url), 'utf8');
  assert.ok(writer.includes("import { readDraftStructure } from './native-draft-structure-reader.mts'"));
  assert.ok(source.includes("export { readDraftStructure } from './native-draft-structure-reader.mts'"));
  assert.ok(!source.includes('function readDraftStructure('));
  const reader = readFileSync(new URL('../../experiments/cms-native-next/native-draft-structure-reader.mts', import.meta.url), 'utf8');
  assert.ok(reader.includes('if (!validDraftStructure(structure)) throw incompatible();'));
});


test('diagnóstico de adoção convertido usa contratos tipados e prova obrigatória', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-adoption-preflight.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-adoption-preflight.mts'"));
  assert.ok(!prepare.includes("'native-adoption-preflight.mjs'"));
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-preflight.mts', import.meta.url), 'utf8');
  assert.ok(source.includes("import { readDraftStructure } from './native-draft-structure-reader.mts'"));
  const proof = readFileSync(new URL('../../experiments/cms-native-next/native-content-read-ci.mjs', import.meta.url), 'utf8');
  assert.ok(proof.includes("from './native-adoption-preflight.mts'"));
  const cmsTs = JSON.parse(readFileSync(new URL('../../experiments/cms-content/tsconfig.contracts.json', import.meta.url), 'utf8'));
  assert.deepEqual(cmsTs.compilerOptions.types, ['node']);
});


test('gravação editorial SQL usa implementação tipada única e mantém releitura obrigatória', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-draft-structure-writer.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-draft-structure-writer.mts'"));
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-draft-structure.mts', import.meta.url), 'utf8');
  assert.ok(source.includes("export { writeDraftStructure, currentDraftStructure } from './native-draft-structure-writer.mts'"));
  assert.ok(!source.includes('function writeDraftStructure('));
  assert.ok(!source.includes('function currentDraftStructure('));
  const writer = readFileSync(new URL('../../experiments/cms-native-next/native-draft-structure-writer.mts', import.meta.url), 'utf8');
  assert.ok(writer.includes('!validReferenceId(id) || !validReferenceId(revision) || !validDraftStructure(structure)'));
  assert.ok(writer.includes('if (!isDeepStrictEqual(base, structure) || !isDeepStrictEqual(version, structure)) throw incompatible();'));
});


test('referências editoriais tipadas preservam integração e verificação obrigatória', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-draft-structure.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-draft-structure.mts'"));
  assert.ok(!prepare.includes("'native-draft-structure.mjs'"));
  for (const name of ['native-drafts.mts', 'native-content-read-ci.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-native-next/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-draft-structure.mts'"));
  }
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-draft-structure.mts', import.meta.url), 'utf8');
  assert.ok(source.includes('if (!exactIds(result, categories)) return false;'));
  assert.ok(source.includes('if (!exactIds(result, media)) return false;'));
  assert.ok(source.includes('if (!exactIds(result, ids)) return null;'));
});


test('lotes de dependências históricas usam fronteira SQL tipada e obrigatória', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-dependency-rows.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-dependency-rows.mts'"));
  const adapter = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-provenance.mts', import.meta.url), 'utf8');
  assert.ok(adapter.includes('return inspectHistoricalDependencies(client, input, services)'));
  assert.ok(adapter.includes('projectPersistedDocument(collection, doc, definitions)'));
  assert.ok(adapter.includes('normalizeImportEvidence(verifyAdoptionImportEvidence({ ...input, definitions }))'));
  assert.ok(adapter.includes('const services: HistoricalEvidenceServices = {'));
  assert.ok(adapter.includes('client: HistoricalProjectionClient, input: unknown = {}): Promise<DependencyInspection>'));
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-provenance-core.mts', import.meta.url), 'utf8');
  assert.ok(source.includes('indexDependencyLinks(links, dependencies.length)'));
  assert.ok(source.includes('indexDependencyDocuments(categories, categoryIds)'));
  assert.ok(source.includes('indexDependencyDocuments(media, mediaIds)'));
  assert.ok(source.includes('normalizeDependencyMedia(row)'));
  assert.ok(source.includes("from './native-dependency-expectation.mts'"));
  assert.ok(source.includes("prepareDependencyExpectation(input, (doc) => project('entries', doc))"));
  assert.ok(source.indexOf("if (expectation.classification === 'blocked')") < source.indexOf('await readAdoptionProvenanceRows(client'));
  assert.ok(source.includes('[logicalKeys, physicalKeys, dependencies.length + 1]'));
  assert.ok(prepare.includes("'native-dependency-expectation.mts'"));
  assert.ok(prepare.includes("'native-adoption-provenance-core.mts'"));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-adoption-provenance-core.test.mjs'));
  assert.ok(source.includes("classification: 'dependency-evidence-matched', revision: pair.revision, authorized: false"));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-dependency-expectation.test.mjs'));
  const expectation = readFileSync(new URL('../../experiments/cms-native-next/native-dependency-expectation.mts', import.meta.url), 'utf8');
  assert.ok(expectation.includes('used.size !== map.size'));
  assert.ok(expectation.includes('isDeepStrictEqual(project(intended), project(expectedDocument))'));
  assert.ok(expectation.includes("classification: 'ready'"));
  assert.ok(!source.includes('Number(actual[key])'));
});


test('leitura SQL histórica usa contrato tipado e conserva normalização semântica obrigatória', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-import-sql-reader.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-import-sql-reader.mts'"));
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-import-projection.mts', import.meta.url), 'utf8');
  assert.ok(source.includes("import { createHistoricalProjectionReader } from './native-import-projection-core.mts'"));
  assert.ok(source.includes('export const { readImportedEntry, inspectImportedRevisionPair } = createHistoricalProjectionReader('));
  assert.ok(source.includes("readHistoricalProjectionLimits(definitions),"));
  assert.ok(source.includes("(doc) => projectPersistedDocument('entries', doc, definitions)"));
  assert.ok(!source.includes('async function readDocument('));
  const core = readFileSync(new URL('../../experiments/cms-native-next/native-import-projection-core.mts', import.meta.url), 'utf8');
  assert.ok(core.includes("import { readHistoricalDocument, type HistoricalDocument, type HistoricalReadLimits } from './native-import-sql-reader.mts'"));
  assert.ok(core.includes('await readHistoricalDocument(client, id, revision, { blockLimit, runLimit, itemLimit })'));
  assert.ok(core.includes('for (const doc of docs) project(doc);'));
  assert.ok(core.includes('isDeepStrictEqual(project(document), project(version))'));
  assert.ok(core.includes('row.same_timestamps !== true'));
  assert.ok(core.includes("classification: 'revision-pair-matched', revision: row.id, authorized: false"));
  assert.ok(!core.includes('async function children('));
  assert.ok(prepare.includes("'native-import-projection-core.mts'"));
  assert.ok(prepare.includes("'native-historical-adapter-contract.mts'"));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-historical-adapter-contract.test.mjs'));
  const nextTs = JSON.parse(readFileSync(new URL('../../experiments/cms-native-next/tsconfig.json', import.meta.url), 'utf8'));
  const proof = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-provenance-ci.mjs', import.meta.url), 'utf8');
  for (const name of ['native-adoption-provenance', 'native-import-projection']) {
    assert.ok(nextTs.include.includes(name + '.mts'));
    assert.ok(prepare.includes("'" + name + ".mts'"));
    assert.ok(!prepare.includes("'" + name + ".mjs'"));
    assert.ok(!existsSync(new URL('../../experiments/cms-native-next/' + name + '.mjs', import.meta.url)));
    assert.ok(proof.includes("from './" + name + ".mts'"));
  }
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-import-projection-core.test.mjs'));
  const reader = readFileSync(new URL('../../experiments/cms-native-next/native-import-sql-reader.mts', import.meta.url), 'utf8');
  assert.ok(reader.includes('const rowBudget = 4096;'));
});


test('verificação de sintaxe TypeScript não ignora arquivos nem aceita sintaxe inválida', () => {
  const check = (source) => execFileSync(process.execPath, ['--input-type=module', '--check'], {
    input: stripTypeScriptTypes(source, { mode: 'strip' }), stdio: 'pipe', timeout: 10000,
  });
  assert.doesNotThrow(() => check('type Id = number; export const id: Id = 1;'));
  assert.throws(() => check('export const id: number = ;'));
  assert.throws(() => check('export enum Invalid { A }'));
});


test('contratos nativos de segurança tipados integram preparação e provas obrigatórias', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-security-contracts.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  for (const name of ['native-recovery', 'native-security-events', 'native-totp-envelope', 'native-admission']) {
    assert.ok(prepare.includes("'" + name + ".mts'"));
    assert.ok(!prepare.includes("'" + name + ".mjs'"));
    assert.ok(!existsSync(new URL('../../experiments/cms-identity/' + name + '.mjs', import.meta.url)));
  }
});


test('entradas tipadas de conta e sessão integram consumidores e gates obrigatórios', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-identity-inputs.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-identity-inputs.mts'").length - 1, 2);
  for (const name of ['native-account-service.mts', 'native-session-transactions.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-identity/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-identity-inputs.mts'"));
  }
});


test('leitores SQL de identidade tipados integram a preparação e o gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-mfa-rows.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-mfa-rows.mts'").length - 1, 2);
  for (const name of ['native-totp-enrollment.mjs', 'native-mfa-service-core.mts', 'native-session-lock.mts']) {
    const consumer = readFileSync(new URL('../../experiments/cms-identity/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-mfa-rows.mts'"));
  }
});


test('execução tipada de sessão integra preparação, consumidor e gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-session-execution.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-session-execution.mts'").length - 1, 2);
  const consumer = readFileSync(new URL('../../experiments/cms-identity/native-session-transactions.mjs', import.meta.url), 'utf8');
  assert.ok(consumer.includes("from './native-session-execution.mts'"));
  assert.ok(consumer.includes('requireClosed(payload);\n  return enqueue(payload, work);'));
  assert.ok(consumer.includes('runNativeLockedSession(payload.db.pool, (value) => nativeUser(payload, value), token, work)'));
  const lock = readFileSync(new URL('../../experiments/cms-identity/native-session-lock.mts', import.meta.url), 'utf8');
  assert.ok(lock.includes('runNativeSessionTransaction(pool, async (client) =>'));
});


test('gravações de fatores tipadas integram consumidores, preparação e gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-factor-writes.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-factor-writes.mts'").length - 1, 2);
  for (const name of ['native-totp-enrollment.mjs', 'native-mfa-service-core.mts']) {
    const consumer = readFileSync(new URL('../../experiments/cms-identity/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-factor-writes.mts'"));
  }
});


test('persistência tipada de recuperação e sessões integra consumidor, preparação e gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-mfa-session-writes.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-mfa-session-writes.mts'").length - 1, 2);
  const consumer = readFileSync(new URL('../../experiments/cms-identity/native-mfa-service-core.mts', import.meta.url), 'utf8');
  assert.ok(consumer.includes("from './native-mfa-session-writes.mts'"));
  assert.ok(!consumer.includes('async function replaceRecovery('));
});


test('orquestração TOTP tipada integra adaptador, preparação e gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-totp-service.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-totp-service.mts'").length - 1, 2);
  const adapter = readFileSync(new URL('../../experiments/cms-identity/native-totp-enrollment.mjs', import.meta.url), 'utf8');
  assert.ok(adapter.includes("from './native-totp-service.mts'"));
  assert.ok(adapter.includes('withNativeSessionLock(payload, token, work)'));
  assert.ok(adapter.includes('{ matchNativeTotpStep, nativeTotpUri }'));
  assert.ok(!adapter.includes('async function prove('));
  const core = readFileSync(new URL('../../experiments/cms-identity/native-totp-service.mts', import.meta.url), 'utf8');
  for (const dependency of ['native-mfa-rows', 'native-factor-writes', 'native-totp-envelope']) {
    assert.ok(core.includes("from './" + dependency + ".mts'"));
  }
});


test('núcleo MFA tipado integra adaptador, preparação e gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-mfa-service-core.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-mfa-service-core.mts'").length - 1, 2);
  const adapter = readFileSync(new URL('../../experiments/cms-identity/native-mfa-service.mjs', import.meta.url), 'utf8');
  assert.ok(adapter.includes("from './native-mfa-service-core.mts'"));
  assert.ok(adapter.includes('withNativeSessionLock(payload, token, work)'));
  assert.ok(adapter.includes('{ matchNativeTotpStep, nativeTotpUri }'));
  assert.ok(adapter.includes('getFieldsToSign({ collectionConfig, email, user, sid })'));
  assert.ok(adapter.includes('jwtSign({ fieldsToSign, secret: payload.secret, tokenExpiration })'));
  assert.ok(!adapter.includes('async function authorize('));
  const core = readFileSync(new URL('../../experiments/cms-identity/native-mfa-service-core.mts', import.meta.url), 'utf8');
  for (const dependency of ['native-totp-service', 'native-mfa-rows', 'native-factor-writes', 'native-mfa-session-writes', 'native-access-policy', 'native-security-events']) {
    assert.ok(core.includes("from './" + dependency + ".mts'"));
  }
});


test('serviço tipado de contas integra adaptador, preparação e gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-account-service.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-account-service.mts'").length - 1, 2);
  const adapter = readFileSync(new URL('../../experiments/cms-identity/native-account-transactions.mts', import.meta.url), 'utf8');
  assert.ok(adapter.includes("from './native-account-service.mts'"));
  assert.ok(adapter.includes('!isPersistenceFixtureAllowed()'));
  assert.ok(adapter.includes('db.poolOptions?.connectionString !== connectionString'));
  assert.ok(adapter.includes('return changeNativeAccountCore(db.pool, input, audit)'));
  const core = readFileSync(new URL('../../experiments/cms-identity/native-account-service.mts', import.meta.url), 'utf8');
  assert.ok(core.includes("from './native-security-events.mts'"));
  assert.ok(core.includes("FOR UPDATE"));
});


test('serviço tipado de login/logout integra adaptador e gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-session-service.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-session-service.mts'").length - 1, 2);
  const adapter = readFileSync(new URL('../../experiments/cms-identity/native-session-transactions.mjs', import.meta.url), 'utf8');
  assert.ok(adapter.includes("from './native-session-service.mts'"));
  assert.ok(adapter.includes('overrideAccess: false'));
  assert.ok(adapter.includes('req.transactionID === id'));
  assert.ok(adapter.includes('transaction: (work) => inTransaction(payload'));
  const core = readFileSync(new URL('../../experiments/cms-identity/native-session-service.mts', import.meta.url), 'utf8');
  assert.ok(core.includes("from './native-identity-inputs.mts'"));
  assert.ok(core.includes('await deps.persisted(user)'));
  assert.ok(core.includes('await deps.absent(user.id, user.sid)'));
});


test('prova de vínculo MFA usa fronteira TypeScript e integra os gates existentes', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-mfa-binding-boundary.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-mfa-binding-boundary.mts'"));
  assert.ok(!prepare.includes("'native-mfa-binding-boundary.mjs'"));
  assert.ok(!existsSync(new URL('../../experiments/cms-identity/native-mfa-binding-boundary.mjs', import.meta.url)));
  for (const name of ['native-mfa-binding-ci.mjs', 'native-mfa-binding-boundary.test.mjs', 'native-payload-types.mts']) {
    const consumer = readFileSync(new URL('../../experiments/cms-identity/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-mfa-binding-boundary.mts'"));
  }
});


test('foundation e adaptador de contas usam TypeScript sem manter cópias JS', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'environment.mts'").length - 1, 2);
  assert.equal(prepare.split("'native-account-transactions.mts'").length - 1, 2);
  assert.ok(prepare.includes("'native-account-transactions.test.mjs'"));
  assert.ok(!prepare.includes("'environment.mjs'"));
  assert.ok(!prepare.includes("'native-account-transactions.mjs'"));
  assert.ok(!existsSync(new URL('../../experiments/cms-foundation/environment.mjs', import.meta.url)));
  assert.ok(!existsSync(new URL('../../experiments/cms-identity/native-account-transactions.mjs', import.meta.url)));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-foundation/environment.test.mjs'));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-account-transactions.test.mjs'));
  const adapter = readFileSync(new URL('../../experiments/cms-identity/native-account-transactions.mts', import.meta.url), 'utf8');
  assert.ok(adapter.includes("from './environment.mts'"));
});


test('lock tipado de sessão integra preparação, autenticação e gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-session-lock.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-session-lock.mts'").length - 1, 2);
  const adapter = readFileSync(new URL('../../experiments/cms-identity/native-session-transactions.mjs', import.meta.url), 'utf8');
  assert.ok(adapter.includes("from './native-session-lock.mts'"));
  const core = readFileSync(new URL('../../experiments/cms-identity/native-session-lock.mts', import.meta.url), 'utf8');
  assert.ok(core.includes('SELECT consumed FROM public.ntc_identity_bootstrap WHERE singleton = 1 FOR UPDATE'));
  assert.ok(core.includes('await authenticate(token)'));
  assert.ok(core.includes('FOR UPDATE OF u, s'));
  assert.ok(core.includes('readLockedSession(session, user.id, user._sid)'));
});


test('validação HTTP tipada antecede admissão e integra gate obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-http-request.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-http-request.mts'").length - 1, 2);
  const boundary = readFileSync(new URL('../../experiments/cms-identity/native-http-boundary.mjs', import.meta.url), 'utf8');
  assert.ok(boundary.includes("from './native-http-request.mts'"));
  const request = readFileSync(new URL('../../experiments/cms-identity/native-http-request.mts', import.meta.url), 'utf8');
  const dispatch = readFileSync(new URL('../../experiments/cms-identity/native-http-dispatch-core.mts', import.meta.url), 'utf8');
  const validate = request.indexOf('await readNativeHttpRequest(request,');
  const refusal = request.indexOf('if (!parsed.ok) return parsed.response;', validate);
  const delegate = request.indexOf('return dispatch(parsed);', refusal);
  assert.ok(validate >= 0 && refusal > validate && delegate > refusal);
  const wrapper = boundary.indexOf('return withValidatedNativeHttpRequest(');
  const callback = boundary.indexOf('(parsed) => dispatchNativeHttpCore(', wrapper);
  const context = boundary.indexOf('mfaContext.admissionKey', callback);
  const binding = boundary.indexOf('load: () => getPayload', context);
  assert.ok(wrapper >= 0 && callback > wrapper && context > callback && binding > context);
  const load = dispatch.indexOf('payload = await ports.load()');
  const admission = dispatch.indexOf('admitted = await ports.admit', load);
  assert.ok(load >= 0 && admission > load);
  assert.ok(pkg.scripts['test:workflow-security'].includes('native-http-dispatch-core.test.mjs'));
});


test('leitor de conteúdo TypeScript integra preparação, consumidor e testes obrigatórios', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-content-read.mts'"));
  assert.ok(prepare.includes("'native-content-read.test.mjs'"));
  assert.ok(!prepare.includes("'native-content-read.mjs'"));
  assert.ok(!existsSync(new URL('../../experiments/cms-native-next/native-content-read.mjs', import.meta.url)));
  const handler = readFileSync(new URL('../../experiments/cms-native-next/native-next-handler.mts', import.meta.url), 'utf8');
  assert.ok(handler.includes("from './native-content-read.mts'"));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-content-read.test.mjs'));
});


test('direitos de mídia em TypeScript integram preparação, consumidores e testes obrigatórios', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-media-rights.mts'"));
  assert.ok(prepare.includes("'native-media-rights.test.mjs'"));
  assert.ok(!prepare.includes("'native-media-rights.mjs'"));
  assert.ok(!existsSync(new URL('../../experiments/cms-native-next/native-media-rights.mjs', import.meta.url)));
  for (const name of ['native-next-handler.mts', 'native-media-rights-ci.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-native-next/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-media-rights.mts'"));
  }
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-media-rights.test.mjs'));
});


test('mídia privada em TypeScript integra preparação, consumidores e testes obrigatórios', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-private-media.mts'"));
  assert.ok(prepare.includes("'native-private-media.test.mjs'"));
  assert.ok(!prepare.includes("'native-private-media.mjs'"));
  assert.ok(!existsSync(new URL('../../experiments/cms-native-next/native-private-media.mjs', import.meta.url)));
  for (const name of ['native-media-upload.mjs', 'native-private-media-ci.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-native-next/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-private-media.mts'"));
  }
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-private-media.test.mjs'));
});


test('núcleo TypeScript de upload integra preparação e gate obrigatório', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-media-upload-core.mts'"));
  assert.ok(prepare.includes("'native-media-upload-authority.mts'"));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-media-upload-core.test.mjs'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-media-upload-authority.test.mjs'));
  const authority = readFileSync(new URL('../../experiments/cms-native-next/native-media-upload-authority.mts', import.meta.url), 'utf8');
  assert.ok(authority.includes('(await authority.check(token)) === true'));
  assert.ok(authority.includes("throw new Error('Resultado de mídia incompatível.')"));
  const core = readFileSync(new URL('../../experiments/cms-native-next/native-media-upload-core.mts', import.meta.url), 'utf8');
  assert.ok(core.includes('activeUploads -= 1'));
  assert.ok(core.includes('request.signal.aborted'));
  assert.ok(core.includes('10000'));
});


test('contrato TypeScript de comandos editoriais integra preparação, consumidor e gate obrigatório', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-draft-command.mts'"));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-draft-command.test.mjs'));
  const draft = readFileSync(new URL('../../experiments/cms-native-next/native-drafts.mts', import.meta.url), 'utf8');
  assert.ok(draft.includes("export { validDraftCommand } from './native-draft-command.mts'"));
  assert.ok(!draft.includes('function validDraftCommand('));
  assert.ok(draft.includes("if (!validDraftCommand(data) || !permitsNativeAction(actor, 'admin.access')) return false;"));
  const contract = readFileSync(new URL('../../experiments/cms-native-next/native-draft-command.mts', import.meta.url), 'utf8');
  assert.ok(contract.includes('data: unknown): data is DraftCommand'));
  assert.ok(contract.includes('validDraftStructure(structure)'));
});


test('histórico editorial tipado preserva versão ativa e evidências de publicação', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-draft-history.mts'"));
  assert.ok(prepare.includes("'native-draft-history.test.mjs'"));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-draft-history.test.mjs'));
  const draft = readFileSync(new URL('../../experiments/cms-native-next/native-drafts.mts', import.meta.url), 'utf8');
  assert.ok(draft.includes("import { project, readHistory, snapshot, pruneDraftVersions } from './native-draft-history.mts'"));
  for (const name of ['project', 'reviewInfo', 'readHistory', 'snapshot', 'pruneDraftVersions']) assert.ok(!draft.includes('function ' + name + '('));
  const core = readFileSync(new URL('../../experiments/cms-native-next/native-draft-history.mts', import.meta.url), 'utf8');
  for (const rule of ['LIMIT 10 FOR SHARE', 'OFFSET 10', 'h.revision, h.review_revision, h.published_revision', 'r.approved_revision, r.published_revision', 'w.reopened_revision']) assert.ok(core.includes(rule));
});


test('evidência de publicação tipada integra preparação, consumidor e gate obrigatório', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-publication-evidence.mts'"));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-publication-evidence.test.mjs'));
  const draft = readFileSync(new URL('../../experiments/cms-native-next/native-drafts.mts', import.meta.url), 'utf8');
  const workflow = readFileSync(new URL('../../experiments/cms-native-next/native-publication-workflow.mts', import.meta.url), 'utf8');
  assert.ok(workflow.includes("import { classifyPublication, recordPublication, recordWithdrawal } from './native-publication-evidence.mts'"));
  assert.ok(workflow.includes('classifyPublication(client, row, row.published_revision, deps.readDraftStructure)'));
  assert.ok(!draft.includes('async function classifyPublication('));
  const core = readFileSync(new URL('../../experiments/cms-native-next/native-publication-evidence.mts', import.meta.url), 'utf8');
  assert.ok(core.includes('ntc-publication-jsonb-v1'));
  assert.ok(core.includes('ntc_security.publication_receipts'));
  assert.ok(core.includes('ntc_security.publication_withdrawals'));
  assert.ok(core.includes('sha256(convert_to(($1::jsonb)::text'));
});


test('leitura de proveniência, histórico e comparação em TypeScript integra o consumidor e os gates', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-publication-read.mts'"));
  assert.ok(prepare.includes("'native-publication-read.test.mjs'"));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-publication-read.test.mjs'));
  const draft = readFileSync(new URL('../../experiments/cms-native-next/native-drafts.mts', import.meta.url), 'utf8');
  assert.ok(draft.includes("import { readComparison, readPublicationHistory, readProvenance } from './native-publication-read.mts'"));
  for (const name of ['readComparison', 'readPublicationHistory', 'readProvenance']) assert.ok(!draft.includes('async function ' + name + '('));
  assert.ok(draft.includes('readComparison(client, row, current, data.target, actor, readDraftStructure, referencesAllowed)'));
  assert.ok(draft.includes('readComparison(client, row, current, data.target, undefined, readDraftStructure, referencesAllowed)'));
  const core = readFileSync(new URL('../../experiments/cms-native-next/native-publication-read.mts', import.meta.url), 'utf8');
  assert.ok(core.includes('FOR UPDATE OF e, h'));
  assert.ok(core.includes("permitsNativeAction(actor, 'draft.read'"));
  assert.ok(core.includes('ORDER BY candidate.id DESC LIMIT 6'));
  assert.ok(core.includes('classifyPublication(client, row, id, readStructure)'));
  assert.ok(core.includes('await referencesAllowed(client, row.owner_id, previous)'));
});


test('publicação e retirada em TypeScript integram o consumidor, o typecheck e os testes', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-publication-workflow.mts'"));
  assert.ok(prepare.includes("'native-publication-workflow.test.mjs'"));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-publication-workflow.test.mjs'));
  const draft = readFileSync(new URL('../../experiments/cms-native-next/native-drafts.mts', import.meta.url), 'utf8');
  assert.ok(draft.includes("import { publishDraft, readPublication, withdrawPublication } from './native-publication-workflow.mts'"));
  assert.ok(draft.includes('const publicationDependencies = { currentDraftStructure, readDraftStructure, referencesAllowed, publicationMedia, writeDraftStructure }'));
  for (const name of ['publishDraft', 'loadPublication', 'readPublication', 'withdrawPublication']) assert.ok(!draft.includes('async function ' + name + '('));
  assert.ok(draft.includes('publishDraft(client, actor, row, current, data, publicationDependencies)'));
  assert.ok(draft.includes('withdrawPublication(client, actor, data, publicationDependencies)'));
  assert.ok(draft.includes('readPublication(client, actor, data.slug, publicationDependencies)'));
  const workflow = readFileSync(new URL('../../experiments/cms-native-next/native-publication-workflow.mts', import.meta.url), 'utf8');
  for (const rule of ['FOR UPDATE OF e, h, v, a', 'await recordPublication(client', 'await recordWithdrawal(client', "await auditSecurity(client, 'content.publish'", "await auditSecurity(client, 'content.unpublish'"]) assert.ok(workflow.includes(rule));
});


test('serviço editorial integral em TypeScript substitui JavaScript e integra gates obrigatórios', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-drafts.mts'"));
  assert.ok(prepare.includes("'native-drafts.test.mjs'"));
  assert.ok(!prepare.includes("'native-drafts.mjs'"));
  assert.ok(!existsSync(new URL('../../experiments/cms-native-next/native-drafts.mjs', import.meta.url)));
  for (const name of ['native-next-handler.mts', 'native-drafts-ci.mjs', 'native-media-rights-ci.mjs', 'native-draft-structure-ci.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-native-next/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-drafts.mts'"));
  }
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-drafts.test.mjs'));
  const draft = readFileSync(new URL('../../experiments/cms-native-next/native-drafts.mts', import.meta.url), 'utf8');
  assert.ok(draft.includes('runDraftCommand(client: DraftClient, actor: unknown, data: unknown)'));
  assert.ok(draft.includes("data.command === 'session-check') return false;"));
  assert.ok(draft.includes('const row = draftHead(raw)'));
  assert.ok(draft.includes('revision <= row.revision'));
});


test('ambiente Next em TypeScript integra preparação, consumidores e gate obrigatório', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-next-environment.mts'"));
  assert.ok(prepare.includes("'native-next-environment.test.mjs'"));
  assert.ok(!prepare.includes("'native-next-environment.mjs'"));
  assert.ok(!existsSync(new URL('../../experiments/cms-native-next/native-next-environment.mjs', import.meta.url)));
  for (const name of ['next.config.mjs', 'native-admin-session.mjs', 'app/ntc-admin-preview/page.tsx', 'native-admin-config.mjs', 'native-next-handler.mts', 'native-next-ci.mjs', 'native-private-media-ci.mjs', 'native-drafts-ci.mjs', 'native-media-rights-ci.mjs', 'native-content-read-ci.mjs', 'native-draft-structure-ci.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-native-next/' + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes('native-next-environment.mts'));
    assert.ok(!consumer.includes('native-next-environment.mjs'));
  }
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-next-environment.test.mjs'));
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-next-environment.mts', import.meta.url), 'utf8');
  assert.ok(source.includes('new Set([key, admission, secret]).size !== 3'));
  assert.ok(source.includes('bytes.fill(0)'));
  assert.ok(source.includes('admissionBytes.fill(0)'));
});


test('contratos TypeScript de interface e sessão administrativa integram consumidores e gates', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  for (const name of ['native-admin-session-headers.mts', 'native-admin-session-headers.test.mjs', 'native-admin-ui-contract.test.mjs']) assert.ok(prepare.includes("'" + name + "'"));
  assert.ok(prepare.includes("cpSync(join(nativeNext, 'app'), join(nativeNextTarget, 'app'), { recursive: true })"));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  for (const name of ['native-admin-session-headers.test.mjs', 'native-admin-ui-contract.test.mjs']) assert.ok(foundation.scripts.test.includes('native-next/' + name));
  const root = '../../experiments/cms-native-next/';
  const nav = readFileSync(new URL(root + 'app/ntc-admin-preview/AdminNavigation.tsx', import.meta.url), 'utf8');
  const records = readFileSync(new URL(root + 'app/ntc-native-admin/ContentRecords.tsx', import.meta.url), 'utf8');
  const session = readFileSync(new URL(root + 'native-admin-session.mjs', import.meta.url), 'utf8');
  assert.ok(nav.includes("from '../admin-read-contract.mts'"));
  assert.ok(nav.includes('!validNavigation(data)'));
  assert.ok(!nav.includes('function validNavigation('));
  assert.ok(records.includes("from '../admin-read-contract.mts'"));
  assert.ok(records.includes('!validResult(data, collection, cursor)'));
  assert.ok(!records.includes('function validResult('));
  assert.ok(session.includes('readNativeAdminToken(headers, origin)'));
  assert.ok(session.includes('return token ? resolveActor(token) : null'));
  assert.ok(session.includes("mfa.authorize(token, 'admin.access'"));
  const headers = readFileSync(new URL(root + 'native-admin-session-headers.mts', import.meta.url), 'utf8');
  assert.ok(headers.includes("return readSessionCookie(headers.get('cookie'))"));
});


test('infraestrutura TSX do Next usa dependências fixadas e verificação antes do servidor', () => {
  const root = '../../';
  const read = path => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  const pkg = JSON.parse(read('experiments/cms-foundation/package.template.json'));
  const lock = JSON.parse(read('experiments/cms-foundation/package-lock.json'));
  const web = JSON.parse(read('web/package.json'));
  const rootLock = JSON.parse(read('package-lock.json'));
  for (const name of ['typescript', '@types/react', '@types/react-dom']) {
    assert.equal(pkg.devDependencies[name], web.devDependencies[name]);
    assert.equal(lock.packages[''].devDependencies[name], pkg.devDependencies[name]);
    assert.equal(lock.packages['node_modules/' + name].version, pkg.devDependencies[name]);
    assert.equal(lock.packages['node_modules/' + name].integrity, rootLock.packages['node_modules/' + name].integrity);
  }
  const config = JSON.parse(read('experiments/cms-native-next/tsconfig.json'));
  assert.equal(config.compilerOptions.strict, true);
  assert.equal(config.compilerOptions.noUncheckedIndexedAccess, true);
  assert.equal(config.compilerOptions.noEmit, true);
  assert.ok(config.include.includes('app/**/*.tsx'));
  const prepare = read('scripts/prepare-cms-foundation.mjs');
  assert.ok(prepare.includes("'next.config.mjs',\n  'tsconfig.json',"));
  const ci = read('scripts/ci/cms-persistence.sh');
  const check = ci.indexOf('node node_modules/typescript/bin/tsc --project native-next/tsconfig.json');
  assert.ok(check >= 0 && check < ci.indexOf('node node_modules/next/dist/bin/next dev native-next'));
  assert.ok(!ci.includes('! -e native-next/tsconfig.json'));
});


test('componentes administrativos TSX substituem JSX e preservam validação e cancelamento', () => {
  const root = '../../experiments/cms-native-next/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  for (const name of ['app/ntc-admin-preview/AdminNavigation', 'app/ntc-native-admin/ContentRecords', 'app/ntc-admin-preview/layout', 'app/ntc-admin-preview/page']) {
    assert.ok(existsSync(new URL(root + name + '.tsx', import.meta.url)));
    assert.ok(!existsSync(new URL(root + name + '.jsx', import.meta.url)));
  }
  const nav = read('app/ntc-admin-preview/AdminNavigation.tsx');
  const records = read('app/ntc-native-admin/ContentRecords.tsx');
  for (const source of [nav, records]) {
    for (const rule of ['useRef<AbortController | null>(null)', 'const data: unknown = await response.json()', 'pending.current?.abort()', 'pending.current !== controller', "credentials: 'same-origin'", "cache: 'no-store'", "redirect: 'error'", "document.visibilityState === 'hidden'"]) assert.ok(source.includes(rule));
  }
  assert.ok(nav.includes('useState<NavigationItem[]>([])'));
  assert.ok(nav.includes('!validNavigation(data)'));
  assert.ok(records.includes('useState<ContentDocument[]>([])'));
  assert.ok(records.includes('useState<number | null>(null)'));
  assert.ok(records.includes('!validResult(data, collection, cursor)'));
  assert.ok(records.includes('if (!isContentCollection(value)) return'));
  assert.ok(read('app/ntc-admin-preview/layout.tsx').includes('children: ReactNode'));
  assert.ok(read('app/ntc-admin-preview/page.tsx').includes("from './AdminNavigation.tsx'"));
  const dashboard = read('app/ntc-native-admin/Dashboard.tsx');
  assert.ok(dashboard.includes("from '../ntc-admin-preview/AdminNavigation.tsx'"));
  assert.ok(dashboard.includes("from './ContentRecords.tsx'"));
});


test('componentes de mídia e dashboard em TSX integram contratos e import map', () => {
  const root = '../../experiments/cms-native-next/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  for (const name of ['MediaRights', 'PrivateMediaUpload', 'Dashboard']) {
    assert.ok(existsSync(new URL(root + 'app/ntc-native-admin/' + name + '.tsx', import.meta.url)));
    assert.ok(!existsSync(new URL(root + 'app/ntc-native-admin/' + name + '.jsx', import.meta.url)));
  }
  const rights = read('app/ntc-native-admin/MediaRights.tsx');
  const upload = read('app/ntc-native-admin/PrivateMediaUpload.tsx');
  for (const source of [rights, upload]) {
    for (const rule of ['FormEvent<HTMLFormElement>', 'useRef<AbortController | null>(null)', 'const result: unknown = await response.json()', 'pending.current?.abort()', 'pending.current !== controller', "credentials: 'same-origin'", "cache: 'no-store'", "redirect: 'error'", "document.visibilityState === 'hidden'"]) assert.ok(source.includes(rule));
  }
  assert.ok(rights.includes('!matchesDecision(result, data)'));
  assert.ok(rights.includes('!record?.decisionAllowed || !confirmed'));
  assert.ok(upload.includes("typeof titleField === 'string'"));
  assert.ok(upload.includes('!validReceipt(result)'));
  assert.ok(upload.includes("file.size > maxBytes"));
  const dashboard = read('app/ntc-native-admin/Dashboard.tsx');
  assert.ok(dashboard.includes("from './MediaRights.tsx'"));
  assert.ok(dashboard.includes("from './PrivateMediaUpload.tsx'"));
  assert.ok(read('app/ntc-native-admin/importMap.ts').includes('/app/ntc-native-admin/Dashboard.tsx#Dashboard'));
  assert.ok(read('native-admin-config-core.mts').includes('/app/ntc-native-admin/Dashboard.tsx#Dashboard'));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/app/ntc-native-admin/media-contract.test.mjs'));
});


test('editor de blocos TSX mantém os limites e o contrato de edição local', () => {
  const root = '../../experiments/cms-native-next/app/ntc-native-admin/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'DraftBlocks.jsx', import.meta.url)));
  const blocks = read('DraftBlocks.tsx');
  const contract = read('draft-block-fields.mts');
  assert.ok(read('DraftEditor.tsx').includes("from './DraftBlocks.tsx'"));
  for (const rule of ['body: EditableBlock[]', 'useRef<HTMLDivElement | null>(null)', 'useRef<number | null>(null)', 'body.length >= DRAFT_MAX_BLOCKS', 'runs.length >= 8', 'block.items.length >= 8', 'moveBlock(body, index, offset)', 'isChoice(format, runFormats)', 'isChoice(level, headingLevels)', 'isChoice(style, listStyles)']) assert.ok(blocks.includes(rule));
  assert.ok(contract.includes("media: number | ''"));
  assert.ok(contract.includes("from '../../native-draft-structure-contract.mts'"));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/app/ntc-native-admin/draft-block-fields.test.mjs'));
});


test('contratos do editor editorial em TypeScript mantêm a validação e o gate obrigatório', () => {
  const root = '../../experiments/cms-native-next/app/ntc-native-admin/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  const editor = read('DraftEditor.tsx');
  const contract = read('draft-editor-contract.mts');
  assert.ok(editor.includes("from './draft-editor-contract.mts'"));
  for (const name of ['parseCategories', 'writeRequest', 'validReview', 'validDraft', 'validPublication', 'validRepairPlan', 'validPublicationHistory', 'validHistory', 'validComparison', 'validMediaPage', 'sameContent', 'fieldsFromDraft', 'sameRevision']) {
    assert.ok(!editor.includes('function ' + name + '('));
    assert.ok(contract.includes('export function ' + name + '('));
  }
  for (const rule of ['!validDraft(current)', '!validPublicationHistory(draft, publicationId, target)', '!validHistory(draft, loaded)', '!validComparison(draft, loaded, target)', '!validMediaPage(draft, loaded, target)', 'sameRevision(current, snapshot.draft)', 'validDraftStructure(structure)', 'draftJsonBytes(data) > REQUEST_MAX_BYTES']) assert.ok(editor.includes(rule));
  assert.ok(contract.includes("exact(data, 'docs,id,next')"));
  assert.ok(contract.includes('validDraftStructure({ body: data.body, categories: data.categories })'));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/app/ntc-native-admin/draft-editor-contract.test.mjs'));
});


test('vistas de revisão TSX e resolução tipada preservam prévia privada e escolhas locais', () => {
  const root = '../../experiments/cms-native-next/app/ntc-native-admin/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  const editor = read('DraftEditor.tsx');
  const views = read('DraftRevisionViews.tsx');
  assert.ok(editor.includes("from './DraftRevisionViews.tsx'"));
  assert.ok(editor.includes('setFields(resolveConflictFields(current, fields, resolution.selected))'));
  assert.ok(editor.includes('sameRevision(current, resolution.current)'));
  for (const name of ['DraftComparison', 'DraftPreview', 'LocalConflict']) {
    assert.ok(views.includes('export function ' + name + '('));
    assert.ok(!editor.includes('function ' + name + '('));
  }
  for (const rule of ['body: EditableBlock[]', 'block: DraftBlock', 'draft: Draft', 'comparison: Comparison', 'onSelect: (field: ConflictField, checked: boolean) => void', 'Link desativado:', 'arquivo não carregado', 'Prévia privada da revisão salva', 'disabled={frozen || !changed}']) assert.ok(views.includes(rule));
  assert.ok(!views.includes('dangerouslySetInnerHTML'));
  assert.ok(read('draft-conflict.mts').includes('if (isFrozenDraft(current)) return next'));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/app/ntc-native-admin/draft-conflict.test.mjs'));
});


test('orquestrador editorial TSX mantém sessão, estados tipados e contratos de publicação', () => {
  const root = '../../experiments/cms-native-next/app/ntc-native-admin/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  const editor = read('DraftEditor.tsx');
  assert.ok(!existsSync(new URL(root + 'DraftEditor.jsx', import.meta.url)));
  assert.ok(read('Dashboard.tsx').includes("from './DraftEditor.tsx'"));
  for (const rule of ['useState<Draft | null>(null)', 'useState<EditorStatus>', 'useRef<Suspension | null>', 'const draft: unknown = await response.json()', 'const current: unknown = await response.json()', '!validBinding(confirmedBinding)', '!validWithdrawPlan(draft, slug)', '!validPublishedReceipt(draft, slug)', 'sameRevision(current, resolution.current)', 'pending.current !== controller', 'draftJsonBytes(data) > REQUEST_MAX_BYTES']) assert.ok(editor.includes(rule));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/app/ntc-native-admin/draft-editor-session.test.mjs'));
});


test('transporte Next tipado integra preparação, rota e limites antes de carregar Payload', () => {
  const root = '../../experiments/cms-native-next/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  const handler = read('native-next-handler.mts');
  assert.ok(!existsSync(new URL(root + 'native-next-handler.mjs', import.meta.url)));
  assert.ok(handler.includes('nativeNextHandler(request: Request): Promise<Response>'));
  assert.ok(handler.includes('let config: ReturnType<typeof buildNativeHttpConfig> | undefined'));
  const transport = read('native-next-request.mts');
  const route = read('app/[...slug]/route.ts');
  assert.ok(!existsSync(new URL(root + 'app/[...slug]/route.js', import.meta.url)));
  assert.ok(route.includes('function handle(request: Request): Promise<Response>'));
  assert.ok(route.includes("from '../../native-next-handler.mts'"));
  const nextConfig = JSON.parse(read('tsconfig.json'));
  assert.ok(nextConfig.include.includes('native-next-handler.mts'));
  for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) assert.ok(route.includes('export const ' + method + ' = handle'));
  assert.ok(handler.includes("from './native-next-request.mts'"));
  assert.ok(handler.indexOf('if (!prepared.ok) return prepared.response') < handler.indexOf('config ??= buildNativeHttpConfig'));
  assert.ok(handler.includes('dispatchNativeHttp(prepared.request,'));
  assert.ok(handler.includes('dispatchPrivateUpload(prepared.request,'));
  assert.ok(transport.includes("headers.get('origin') !== origin"));
  assert.ok(transport.includes("headers.has('transfer-encoding')"));
  assert.ok(transport.includes('size !== Number(length)'));
  assert.ok(transport.includes('await reader.cancel()'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-next-request.mts'"));
  assert.ok(prepare.includes("'native-next-request.test.mjs'"));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-next-request.test.mjs'));
});


test('páginas administrativas TSX e projeção de identidade preservam a fronteira MFA', () => {
  const root = '../../experiments/cms-native-next/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  const session = read('native-admin-session.mjs');
  assert.ok(session.includes("mfa.authorize(token, 'admin.access', undefined, readNativeAdminIdentity)"));
  assert.ok(session.includes('cache((token) => resolveNativeAdminActor(token, {'));
  assert.ok(session.includes('admit: (payload) => admitNativeHttp(payload, mfaContext.admissionKey)'));
  const core = read('native-admin-session-core.mts');
  assert.ok(core.indexOf('await authority.load()') < core.indexOf('await authority.admit(payload)'));
  assert.ok(core.indexOf('if ((await authority.admit(payload)) !== true) return null') < core.indexOf('await authority.authorize(payload, token)'));
  assert.ok(core.includes('if (!isAdminIdentity(user)) return null'));
  assert.ok(core.includes("return { id: user.id, email: user.email, collection: 'users', _strategy: 'ntc-native-mfa' }"));
  assert.ok(core.includes('Promise<AdminIdentity | null>'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  for (const name of ['native-admin-session-core.mts', 'native-admin-session-core.test.mjs']) assert.ok(prepare.includes("'" + name + "'"));
  const identity = read('native-admin-identity.mts');
  assert.ok(identity.includes("client.query('SELECT email FROM public.users WHERE id = $1', [id])"));
  assert.ok(identity.includes('result.rows.length !== 1'));
  for (const name of ['layout', 'page']) {
    assert.ok(!existsSync(new URL(root + 'app/ntc-native-admin/' + name + '.jsx', import.meta.url)));
    const source = read('app/ntc-native-admin/' + name + '.tsx');
    assert.ok(source.includes("if (!(await resolveNativeAdminUser(await headers()))) redirect('/ntc-admin-preview')"));
    assert.ok(source.includes("from './importMap.ts'"));
  }
  assert.ok(read('app/ntc-native-admin/layout.tsx').includes('children: ReactNode'));
  assert.ok(read('app/ntc-native-admin/layout.tsx').includes("throw new Error('Operação administrativa indisponível.')"));
  assert.ok(read('app/ntc-native-admin/page.tsx').includes("Object.keys((await searchParams) ?? {}).length !== 0"));
  assert.ok(!existsSync(new URL(root + 'app/ntc-native-admin/importMap.js', import.meta.url)));
  assert.ok(read('app/ntc-native-admin/importMap.ts').includes('/app/ntc-native-admin/Dashboard.tsx#Dashboard'));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  assert.ok(foundation.scripts.test.includes('native-next/native-admin-identity.test.mjs'));
  assert.ok(foundation.scripts.test.includes('native-next/native-admin-session-core.test.mjs'));
});


test('acesso da apresentação administrativa usa exclusivamente a autoridade nativa tipada', () => {
  const root = '../../experiments/cms-native-next/';
  const config = readFileSync(new URL(root + 'native-admin-config.mjs', import.meta.url), 'utf8');
  const access = readFileSync(new URL(root + 'native-admin-presentation-access.mts', import.meta.url), 'utf8');
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  const core = readFileSync(new URL(root + 'native-admin-config-core.mts', import.meta.url), 'utf8');
  assert.ok(config.includes('createNativeAdminPresentationAccess(resolveNativeAdminUser)'));
  assert.ok(config.includes("from './native-admin-config-core.mts'"));
  assert.ok(config.includes('sanitized.endpoints = [];'));
  assert.ok(core.includes('boundary.graphQL?.disable !== true'));
  assert.ok(core.includes('item.endpoints !== false'));
  assert.ok(core.includes('authenticate: presentationAccess.authenticate'));
  assert.ok(core.includes('admin: presentationAccess.admin'));
  assert.ok(core.includes('disableLocalStrategy: { enableFields: true as const }'));
  assert.ok(core.includes('removeTokenFromResponses: true'));
  assert.ok(core.includes('default_transaction_read_only=on'));
  assert.ok(access.includes('if (!req?.user || !req.headers) return false'));
  assert.ok(access.includes('user.id === req.user.id'));
  assert.ok(access.includes("req.user.collection === 'users'"));
  assert.ok(access.includes('return { user: await resolve(headers) }'));
  for (const name of ['native-admin-presentation-access.mts', 'native-admin-presentation-access.test.mjs']) assert.ok(prepare.includes("'" + name + "'"));
  assert.ok(foundation.scripts.test.includes('native-next/native-admin-presentation-access.test.mjs'));
});


test('ambiente e cookies administrativos usam contratos TypeScript e preparação única', () => {
  const root = '../../experiments/cms-admin/';
  const prepare = readFileSync(new URL('../prepare-cms-admin.mjs', import.meta.url), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  for (const name of ['environment', 'cookie-attributes']) {
    assert.ok(prepare.includes("'" + name + ".mts'"));
    assert.ok(!prepare.includes("'" + name + ".mjs'"));
    assert.ok(!existsSync(new URL(root + name + '.mjs', import.meta.url)));
  }
  for (const name of ['admin-content-ci.mjs', 'ci-auth-smoke.mjs', 'ci-seed.mjs', 'environment.test.mjs', 'next.config.mjs', 'payload-cli.mjs', 'payload.config.js', 'proxy.ts', 'start-admin.mjs']) {
    const consumer = readFileSync(new URL(root + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './environment.mts'"));
    assert.ok(!consumer.includes("from './environment.mjs'"));
  }
  for (const name of ['ci-auth-smoke.mjs', 'environment.test.mjs']) {
    const consumer = readFileSync(new URL(root + name, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './cookie-attributes.mts'"));
  }
  assert.ok(pkg.scripts['test:cms-admin'].includes('experiments/cms-admin/environment.test.mjs'));
});


test('metadados de apresentação das coleções usam contrato TypeScript único', () => {
  const root = '../../experiments/cms-admin/';
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const source = readFileSync(new URL(root + 'collection-presentation.mts', import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'collection-presentation.mjs', import.meta.url)));
  assert.equal(prepare.split("'collection-presentation.mts'").length, 3);
  assert.ok(!prepare.includes("'collection-presentation.mjs'"));
  for (const name of ['admin-content-boundary-core.mts', 'collection-presentation.test.mjs']) {
    assert.ok(readFileSync(new URL(root + name, import.meta.url), 'utf8').includes("from './collection-presentation.mts'"));
  }
  assert.ok(readFileSync(new URL(root + 'admin-content-boundary.mjs', import.meta.url), 'utf8').includes("from './admin-content-boundary-core.mts'"));
  const http = readFileSync(new URL('../../experiments/cms-identity/native-http-boundary.mjs', import.meta.url), 'utf8');
  assert.ok(http.includes("from './collection-presentation.mts'"));
  assert.ok(source.includes('Object.hasOwn(groups, slug)'));
  assert.ok(source.includes("slug !== 'users' || includeUsers === true"));
  assert.ok(source.includes('defaultColumns: [...defaultColumns]'));
  assert.ok(source.includes('columns: [...columns]'));
  assert.ok(pkg.scripts['test:cms-admin'].includes('experiments/cms-admin/collection-presentation.test.mjs'));
});


test('identidade visual compartilhada usa TSX e mantém mapas de importação', () => {
  const admin = '../../experiments/cms-admin/';
  const native = '../../experiments/cms-native-next/';
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const brand = read(admin + 'app/(payload)/branding/Brand.tsx');
  assert.ok(!existsSync(new URL(admin + 'app/(payload)/branding/Brand.jsx', import.meta.url)));
  assert.ok(brand.includes("import './brand.css'"));
  const config = read(admin + 'payload.config.js');
  for (const name of ['Logo', 'Icon', 'LoginIntro', 'DashboardIntro']) {
    assert.ok(brand.includes('export function ' + name + '()'));
    assert.ok(config.includes('/app/(payload)/branding/Brand.tsx#' + name));
  }
  assert.ok(read(admin + 'ci-auth-smoke.mjs').includes('/app/(payload)/branding/Brand.tsx#'));
  const map = read(native + 'app/ntc-native-admin/importMap.ts');
  assert.ok(map.includes("from './branding/Brand.tsx'"));
  assert.ok(map.includes('/app/ntc-native-admin/branding/Brand.tsx#Icon'));
  assert.ok(read(native + 'native-admin-config-core.mts').includes('/app/ntc-native-admin/branding/Brand.tsx#Icon'));
  assert.ok(read(native + 'app/ntc-native-admin/Dashboard.tsx').includes("from './branding/Brand.tsx'"));
  const ts = JSON.parse(read(admin + 'tsconfig.json'));
  assert.equal(ts.compilerOptions.strict, true);
  assert.equal(ts.compilerOptions.noUncheckedIndexedAccess, true);
  assert.equal(ts.compilerOptions.noEmit, true);
  assert.deepEqual(ts.compilerOptions.paths['@payload-config'], ['./payload.config.js']);
  assert.ok(ts.include.includes('app/**/*.tsx'));
  assert.ok(!existsSync(new URL(admin + 'jsconfig.json', import.meta.url)));
  const prepareAdmin = read('../prepare-cms-admin.mjs');
  assert.ok(prepareAdmin.includes("'tsconfig.json'"));
  assert.ok(!prepareAdmin.includes("'jsconfig.json'"));
  const prepareFoundation = read('../prepare-cms-foundation.mjs');
  assert.ok(prepareFoundation.includes("join(admin, 'app', '(payload)', 'branding')"));
  assert.ok(prepareFoundation.includes("join(nativeNextTarget, 'app', 'ntc-native-admin', 'branding')"));
});


test('rotas, layout e proxy administrativos usam TypeScript sem alterar a delegação Payload', () => {
  const root = '../../experiments/cms-admin/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  for (const name of ['app/(payload)/layout.jsx', 'app/(payload)/admin/[[...segments]]/page.jsx', 'app/(payload)/admin/[[...segments]]/not-found.jsx', 'app/(payload)/api/[...slug]/route.js', 'proxy.js']) {
    assert.ok(!existsSync(new URL(root + name, import.meta.url)));
  }
  const layout = read('app/(payload)/layout.tsx');
  assert.ok(layout.includes('children: ReactNode'));
  assert.ok(layout.includes("Omit<Parameters<typeof handleServerFunctions>[0], 'config' | 'importMap'>"));
  assert.ok(layout.includes("'use server'"));
  assert.ok(layout.includes('handleServerFunctions({ ...args, config, importMap })'));
  assert.ok(layout.includes("from './admin/importMap.js'"));
  for (const [name, view] of [['page', 'RootPage'], ['not-found', 'NotFoundPage']]) {
    const source = read('app/(payload)/admin/[[...segments]]/' + name + '.tsx');
    assert.ok(source.includes('Parameters<typeof ' + view + '>[0]'));
    assert.ok(source.includes('Parameters<typeof generatePageMetadata>[0]'));
    assert.ok(source.includes(view + '({ config, params, searchParams, importMap })'));
    assert.ok(source.includes("from '../importMap.js'"));
  }
  const route = read('app/(payload)/api/[...slug]/route.ts');
  for (const method of ['GET', 'POST', 'DELETE', 'PATCH', 'PUT', 'OPTIONS']) {
    assert.ok(route.includes('export const ' + method + ' = REST_' + method + '(config)'));
  }
  const proxy = read('proxy.ts');
  assert.ok(proxy.includes('request: NextRequest'));
  assert.ok(proxy.includes('isLocalAdminRequest(request.method, request.headers)'));
  assert.ok(proxy.includes("new NextResponse('Forbidden', { status: 403 })"));
  assert.ok(proxy.includes("'private, no-store'"));
  assert.ok(proxy.includes("'noindex, nofollow, noarchive'"));
  const prepare = readFileSync(new URL('../prepare-cms-admin.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'proxy.ts'"));
  assert.ok(!prepare.includes("'proxy.js'"));
  assert.ok(JSON.parse(read('tsconfig.json')).include.includes('proxy.ts'));
  // Generated by Payload, not a second handwritten implementation.
  assert.ok(existsSync(new URL(root + 'app/(payload)/admin/importMap.js', import.meta.url)));
});


test('contratos de identidade e OTP usam fontes TypeScript únicas', () => {
  const root = '../../experiments/cms-identity/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  for (const name of ['authorization', 'invitation-token', 'totp']) {
    assert.ok(!existsSync(new URL(root + name + '.mjs', import.meta.url)));
    assert.ok(read(name + '.test.mjs').includes("from './" + name + ".mts'"));
  }
  assert.ok(read('payload-authorization.mts').includes("from './authorization.mts'"));
  assert.ok(read('concurrency.mjs').includes("from './invitation-token.mts'"));
  assert.ok(read('concurrency.mjs').includes("from './totp.mts'"));
  assert.ok(read('mfa-verifier.mts').includes("from './totp.mts'"));
  assert.ok(read('mfa-verifier.test.mjs').includes("from './totp.mts'"));
  assert.ok(readFileSync(new URL('../../experiments/cms-authority/authority-integration.mjs', import.meta.url), 'utf8').includes("from '../cms-identity/totp.mts'"));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'authorization.mts'"));
  assert.ok(!prepare.includes("'authorization.mjs'"));
  assert.ok(read('totp.mts').includes('timingSafeEqual(submitted, expected)'));
  assert.ok(read('totp.mts').includes('matches.length === 1'));
});


test('envelope MFA histórico usa contrato TypeScript único e mantém autenticação', () => {
  const root = '../../experiments/cms-identity/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'totp-envelope.mjs', import.meta.url)));
  for (const name of ['mfa-verifier.mts', 'mfa-enrollment.mts', 'mfa-key-reconciliation.mts', 'concurrency.mjs', 'mfa-enrollment.test.mjs', 'mfa-verifier.test.mjs', 'totp-envelope.test.mjs']) {
    assert.ok(read(name).includes("from './totp-envelope.mts'"));
  }
  assert.ok(readFileSync(new URL('../../experiments/cms-authority/mfa-key-provider.mts', import.meta.url), 'utf8').includes("from '../cms-identity/totp-envelope.mts'"));
  const source = read('totp-envelope.mts');
  assert.ok(source.includes("'aes-256-gcm'"));
  assert.ok(source.includes("'ntc:totp:v1:'"));
  assert.ok(source.includes('decipher.final()'));
  assert.ok(source.includes('partial.fill(0)'));
  assert.ok(source.includes('final?.fill(0)'));
});


test('verificador MFA histórico usa contrato TypeScript único e valida envelope antes do provedor', () => {
  const root = '../../experiments/cms-identity/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'mfa-verifier.mjs', import.meta.url)));
  for (const name of ['concurrency.mjs', 'mfa-verifier.test.mjs', 'mfa-verifier-contract.test.mjs']) {
    assert.ok(read(name).includes("from './mfa-verifier.mts'"));
  }
  assert.ok(readFileSync(new URL('../../experiments/cms-authority/authority-integration.mjs', import.meta.url), 'utf8').includes("from '../cms-identity/mfa-verifier.mts'"));
  const source = read('mfa-verifier.mts');
  assert.ok(source.includes('factor.nonce.length !== 12'));
  assert.ok(source.includes('factor.ciphertext.length !== 20'));
  assert.ok(source.includes('factor.auth_tag.length !== 16'));
  assert.ok(source.includes("await client.query('COMMIT')"));
  assert.ok(source.includes('secret.fill(0)'));
  assert.ok(source.includes('verifier.fill(0)'));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-identity'].includes('experiments/cms-identity/mfa-verifier-contract.test.mjs'));
});


test('inscrição MFA histórica usa contrato TypeScript e preserva a reserva antes da cifragem', () => {
  const root = '../../experiments/cms-identity/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'mfa-enrollment.mjs', import.meta.url)));
  for (const name of ['concurrency.mjs', 'mfa-enrollment.test.mjs']) {
    assert.ok(read(name).includes("from './mfa-enrollment.mts'"));
  }
  assert.ok(readFileSync(new URL('../../experiments/cms-authority/authority-integration.mjs', import.meta.url), 'utf8').includes("from '../cms-identity/mfa-enrollment.mts'"));
  const source = read('mfa-enrollment.mts');
  assert.ok(source.includes('reserve_mfa_enrollment'));
  assert.ok(source.includes('publish_mfa_enrollment'));
  assert.ok(source.includes("result?.command !== 'COMMIT'"));
  assert.ok(source.includes('const envelope = await seal(binding, copy)'));
  assert.ok(source.includes('copy.fill(0)'));
  assert.ok(source.includes('key.fill(0)'));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-identity'].includes('experiments/cms-identity/mfa-enrollment.test.mjs'));
});


test('reconciliação MFA usa contrato TypeScript único e plano validado imutável', () => {
  const root = '../../experiments/cms-identity/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'mfa-key-reconciliation.mjs', import.meta.url)));
  for (const name of ['concurrency.mjs', 'mfa-key-reconciliation.test.mjs']) {
    assert.ok(read(name).includes("from './mfa-key-reconciliation.mts'"));
  }
  assert.ok(readFileSync(new URL('../../experiments/cms-authority/authority-integration.mjs', import.meta.url), 'utf8').includes("from '../cms-identity/mfa-key-reconciliation.mts'"));
  const source = read('mfa-key-reconciliation.mts');
  assert.ok(source.includes('begin_mfa_key_recovery'));
  assert.ok(source.includes('complete_mfa_key_recovery'));
  assert.ok(source.includes("committed?.command !== 'COMMIT'"));
  assert.ok(source.includes('const plan: Plan = Object.freeze'));
  assert.ok(source.includes('await authority.activate(token, evidence)'));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-identity'].includes('experiments/cms-identity/mfa-key-reconciliation.test.mjs'));
});


test('autoridade MFA histórica usa contrato TypeScript único e mantém capacidades separadas', () => {
  const root = '../../experiments/cms-authority/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'authority.mjs', import.meta.url)));
  for (const name of ['authority-integration.mjs', 'authority.test.mjs']) {
    assert.ok(read(name).includes("from './authority.mts'"));
  }
  const source = read('authority.mts');
  for (const name of ['createMfaRecoveryAuthority', 'createMfaFenceAuthority', 'createMfaUsageAuthority']) assert.ok(source.includes('export function ' + name));
  assert.ok(source.includes("?.command !== 'COMMIT'"));
  assert.ok(source.includes('ntc_authority.lock_recovery'));
  assert.ok(source.includes('ntc_authority.reserve_use'));
  assert.ok(source.includes('await client.release(discard)'));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-identity'].includes('experiments/cms-authority/authority.test.mjs'));
});


test('provedor MFA histórico usa contrato TypeScript único e preserva admissão e limpeza', () => {
  const root = '../../experiments/cms-authority/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'mfa-key-provider.mjs', import.meta.url)));
  for (const name of ['authority-integration.mjs', 'mfa-key-provider.test.mjs', 'mfa-managed-operations.test.mjs', 'mfa-key-provider-contract.test.mjs']) {
    assert.ok(read(name).includes("from './mfa-key-provider.mts'"));
  }
  const source = read('mfa-key-provider.mts');
  for (const name of ['createAuthorizedMfaSealer', 'createExperimentalMfaKeyProvider', 'createManagedMfaOperations']) assert.ok(source.includes('export function ' + name));
  assert.ok(source.includes('ordinal <= entry.ordinal'));
  assert.ok(source.includes('pending.size >= limit'));
  assert.ok(source.includes('performance.now() >= deadline'));
  assert.ok(source.includes('controller.abort()'));
  assert.ok(source.includes('pending.delete(abort)'));
  assert.ok(source.includes('copy?.fill(0)'));
  assert.ok(source.includes('dispose(result)'));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-identity'].includes('experiments/cms-authority/mfa-key-provider-contract.test.mjs'));
});


test('autorização Payload usa contrato TypeScript único e mantém resolução confiável', () => {
  const root = '../../experiments/cms-identity/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'payload-authorization.mjs', import.meta.url)));
  for (const name of ['payload-closed-boundary.mts', 'payload-authorization.test.mjs', 'payload-authorization-contract.test.mjs']) {
    assert.ok(read(name).includes("from './payload-authorization.mts'"));
  }
  for (const name of ['import-authorization.mjs', 'owner-assignment-review.mjs']) {
    assert.ok(readFileSync(new URL('../../experiments/cms-migration/' + name, import.meta.url), 'utf8').includes("from '../cms-identity/payload-authorization.mts'"));
  }
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'payload-authorization.mts'"));
  assert.ok(!prepare.includes("'payload-authorization.mjs'"));
  const source = read('payload-authorization.mts');
  assert.ok(source.includes('await resolveVerifiedSession(req)'));
  assert.ok(source.includes('await loadDraftOwner(req, resourceId)'));
  assert.ok(source.includes('session.revokedAt !== null'));
  assert.ok(source.includes("session.assurance !== 'mfa'"));
  assert.ok(source.includes('future(session.idleExpiresAt, checkedAt)'));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-identity'].includes('experiments/cms-identity/payload-authorization-contract.test.mjs'));
});


test('fronteira Payload fechada tem contrato TypeScript único e preserva negação', () => {
  const root = '../../experiments/cms-identity/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'payload-closed-boundary.mjs', import.meta.url)));
  for (const name of ['payload-framework.test.mjs', 'payload-authorization.test.mjs', 'payload-closed-boundary.test.mjs']) {
    assert.ok(read(name).includes("from './payload-closed-boundary.mts'"));
  }
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'payload-closed-boundary.mts'"));
  assert.ok(!prepare.includes("'payload-closed-boundary.mjs'"));
  const source = read('payload-closed-boundary.mts');
  assert.ok(source.includes('createClosedPayloadBoundary(): ClosedPayloadBoundary'));
  assert.ok(source.includes('disableLocalStrategy: true'));
  assert.ok(source.includes('useAPIKey: false'));
  assert.ok(source.includes('useSessions: false'));
  assert.ok(source.includes('authenticate: async () => ({ user: null })'));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-identity'].includes('experiments/cms-identity/payload-closed-boundary.test.mjs'));
});


test('transporte de concorrência usa contrato TypeScript único e Docker local isolado', () => {
  const root = '../../experiments/cms-identity/';
  const read = (path) => readFileSync(new URL(root + path, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'concurrency-transport.mjs', import.meta.url)));
  for (const name of ['concurrency.mjs', 'concurrency-transport.test.mjs']) {
    assert.ok(read(name).includes("from './concurrency-transport.mts'"));
  }
  assert.ok(readFileSync(new URL('../../experiments/cms-authority/authority-integration.mjs', import.meta.url), 'utf8').includes("from '../cms-identity/concurrency-transport.mts'"));
  const source = read('concurrency-transport.mts');
  assert.ok(source.includes("command: '/usr/bin/docker'"));
  assert.ok(source.includes("'unix:///var/run/docker.sock'"));
  assert.ok(source.includes("env: { LANG: 'C.UTF-8' }"));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-identity'].includes('experiments/cms-identity/concurrency-transport.test.mjs'));
});


test('identidade, sessão e apresentação administrativas integram o gate independente e a foundation', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const foundation = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/package.template.json', import.meta.url), 'utf8'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  for (const name of ['native-admin-identity.test.mjs', 'native-admin-session-core.test.mjs', 'native-admin-presentation-access.test.mjs']) {
    assert.ok(existsSync(new URL('../../experiments/cms-native-next/' + name, import.meta.url)));
    assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/' + name));
    assert.ok(foundation.scripts.test.includes('native-next/' + name));
    assert.ok(prepare.includes("'" + name + "'"));
  }
  const core = readFileSync(new URL('../../experiments/cms-native-next/native-admin-session-core.mts', import.meta.url), 'utf8');
  assert.ok(core.includes('if ((await authority.admit(payload)) !== true) return null;'));
  assert.ok(core.indexOf('if ((await authority.admit(payload)) !== true) return null;') < core.indexOf('await authority.authorize(payload, token)'));
  assert.ok(core.includes("return { id: user.id, email: user.email, collection: 'users', _strategy: 'ntc-native-mfa' }"));
});


test('fingerprint histórico usa núcleo TypeScript único e preserva preparação e gate', () => {
  const source = readFileSync(new URL('../../experiments/cms-migration/canonical-fingerprint.mts', import.meta.url), 'utf8');
  const adapter = readFileSync(new URL('../../experiments/cms-migration/payload-contract.mjs', import.meta.url), 'utf8');
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(source.includes("createHash('sha256')"));
  assert.ok(source.includes('JSON.stringify(canonical(value))'));
  assert.ok(source.includes('Object.keys(value)'));
  assert.ok(source.includes('.sort()'));
  assert.ok(adapter.includes("import { canonical, fingerprint, isPlainObject as plain } from './canonical-fingerprint.mts'"));
  assert.ok(adapter.includes('export { fingerprint };'));
  assert.ok(!adapter.includes("createHash('sha256')"));
  assert.ok(prepare.includes("'canonical-fingerprint.mts'"));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-migration/canonical-fingerprint.test.mjs'));
});


test('resolução de fontes usa TypeScript e mantém evidência sem autorização', () => {
  const root = '../../experiments/cms-migration/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'source-resolution.mjs', import.meta.url)));
  assert.ok(read('payload-contract-cli.mjs').includes("from './source-resolution.mts'"));
  assert.ok(read('source-resolution.test.mjs').includes("from './source-resolution.mts'"));
  const source = read('source-resolution.mts');
  assert.ok(source.includes("from './canonical-fingerprint.mts'"));
  assert.ok(source.includes('plan.readyForImport !== false'));
  assert.ok(source.includes('candidateFingerprint: fingerprint(record)'));
  assert.ok(source.includes('readyForImport: false as const'));
  assert.ok(source.includes('authorized: 0 as const'));
  assert.ok(read('local-review.mjs').includes("'source-resolution.test.mjs'"));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-migration/source-resolution.test.mjs'));
});


test('propostas de identidades persistentes usam TypeScript sem conceder autorização', () => {
  const root = '../../experiments/cms-migration/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  assert.ok(!existsSync(new URL(root + 'persistent-identities.mjs', import.meta.url)));
  for (const name of ['payload-contract-cli.mjs', 'persistent-identities.test.mjs', 'persistent-identities-contract.test.mjs']) {
    assert.ok(read(name).includes("from './persistent-identities.mts'"));
  }
  const source = read('persistent-identities.mts');
  assert.ok(source.includes("from './canonical-fingerprint.mts'"));
  assert.ok(source.includes('contract.identityFingerprint !== fingerprint(plan)'));
  assert.ok(source.includes('file.integrityPassed !== true'));
  assert.ok(source.includes('supported && !extension'));
  assert.ok(source.includes('readyForImport: false as const'));
  assert.ok(source.includes('authorized: 0 as const'));
  assert.ok(read('local-review.mjs').includes("'persistent-identities.test.mjs'"));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-migration/persistent-identities.test.mjs'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-migration/persistent-identities-contract.test.mjs'));
  for (const name of ['persistent-identities.test.mjs', 'persistent-identities-contract.test.mjs']) {
    assert.ok(read(name).includes("from './canonical-fingerprint.mts'"));
    assert.ok(read(name).includes("from './payload-contract-schema.mjs'"));
    assert.ok(read(name).includes('await loadContentCollections()'));
  }
});


test('resolução de relações delega ao núcleo tipado sem autorização de importação', () => {
  const root = '../../experiments/cms-migration/';
  const read = name => readFileSync(new URL(root + name, import.meta.url), 'utf8');
  const adapter = read('relation-resolution.mjs');
  const source = read('relation-resolution-core.mts');
  assert.ok(adapter.includes("from './relation-resolution-core.mts'"));
  assert.ok(adapter.includes('export { relationOperationFingerprint }'));
  assert.ok(adapter.includes('compileInstitutionalBatch(contract, identities, definitions)'));
  assert.ok(adapter.includes('return resolveReviewedRelations(batch, operationId, evidence'));
  assert.ok(adapter.includes('projectPersistedDocument(collection, document, definitions)'));
  assert.ok(adapter.includes('classify: classifyManagedDraft'));
  assert.ok(source.includes("'ntc-cms-relation-review-v1'"));
  assert.ok(source.includes('forward.id !== reverse.id'));
  assert.ok(source.includes('physical.has(key)'));
  assert.ok(source.includes('rowIds.has(forward.id)'));
  assert.ok(source.includes('readyForImport: false as const'));
  assert.ok(source.includes('authorized: 0 as const'));
  assert.ok(read('local-review.mjs').includes("'relation-resolution.test.mjs'"));
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-migration/relation-resolution-core.test.mjs'));
});
