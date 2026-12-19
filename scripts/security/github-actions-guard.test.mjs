import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { validateWorkflowSecurity } from './github-actions-guard.mjs';
import { loadContentCollections } from '../../experiments/cms-migration/payload-contract-schema.mjs';
import { buildImportReview } from '../../experiments/cms-migration/import-review.mts';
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
    execFileSync(process.execPath, ['--check', fileURLToPath(new URL(name, directory))], {
      stdio: 'pipe',
      timeout: 10000,
    });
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
    'editorial-routes.mts', '../cms-native-next/native-draft-structure-contract.mts',
    '../cms-identity/native-session-cookie.mts', '../cms-identity/native-auth-diagnostics.mts',
    '../cms-identity/native-access-policy.mts',
    '../cms-identity/native-security-events.mts',
    '../cms-identity/native-admission.mts',
    '../cms-identity/native-identity-boundary.mts', '../cms-identity/native-mfa-boundary.mts',
    '../cms-native-next/native-sql-numeric-contract.mts', '../cms-native-next/native-provenance-reader.mts',
    '../cms-native-next/native-adoption-pin.mts', '../cms-native-next/native-consistent-read.mts',
    '../cms-native-next/native-adoption-digest.mts',
    '../cms-native-next/native-draft-structure-reader.mts',
    '../cms-native-next/native-adoption-preflight.mts',
    '../cms-native-next/native-draft-structure-writer.mts',
    '../cms-native-next/native-draft-structure.mts',
    '../cms-native-next/native-drafts.mts',
    '../cms-native-next/native-dependency-rows.mts',
    '../cms-native-next/native-dependency-expectation.mts',
    '../cms-native-next/native-historical-document-reader.mts',
    '../cms-native-next/native-content-read.mts',
    '../cms-native-next/native-media-rights.mts',
    '../cms-native-next/native-private-media.mts',
    '../cms-foundation/environment.mts',
    '../cms-native-next/native-next-environment.mts',
    '../cms-admin/collection-presentation.mts',
    '../cms-identity/native-totp-envelope.mts',
    '../cms-identity/native-recovery.mts',
    '../cms-identity/native-mfa-binding-boundary.mts',
    '../cms-migration/persisted-projection.mts',
    '../cms-migration/import-review.mts',
    '../cms-migration/identity-plan.mts',
    '../cms-migration/payload-contract.mts',
    '../cms-migration/institutional-import.mts',
    '../cms-admin/environment.mts',
    '../cms-admin/payload-cli.mts',
    '../cms-admin/start-admin.mts',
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
  assert.equal(script.match(/^timeout 90s node smoke\.mts$/gm)?.length, 2);
  for (const stage of ['create', 'update', 'delete']) {
    assert.ok(script.includes('timeout 90s node ci-persistence.mts ' + stage));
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

test('configuração, proxy e rotas do painel anterior passam pelo typecheck estrito em Linux e Windows', () => {
  const config = JSON.parse(
    readFileSync(
      new URL('../../experiments/cms-admin/tsconfig.json', import.meta.url),
      'utf8',
    ),
  );
  assert.deepEqual(config.files, ['next.config.mts', 'payload.config.ts', 'proxy.ts']);
  for (const key of ['strict', 'noUncheckedIndexedAccess', 'noEmit', 'erasableSyntaxOnly'])
    assert.equal(config.compilerOptions[key], true);
  assert.equal(config.compilerOptions.allowJs, false);
  assert.deepEqual(config.compilerOptions.paths['@payload-config'], ['./payload.config.ts']);
  assert.ok(config.include.includes('app/**/*.ts'));
  assert.ok(config.include.includes('app/**/*.tsx'));

  const prepare = readFileSync(new URL('../prepare-cms-admin.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'tsconfig.json'"));
  const webPkg = JSON.parse(
    readFileSync(new URL('../../web/package.json', import.meta.url), 'utf8'),
  );
  assert.equal(
    webPkg.scripts['typecheck:cms:admin'],
    'tsc --project ../.local/cms-admin/tsconfig.json',
  );

  for (const [first, last] of [
    ['windows-e2e', 'cms-foundation'],
    ['cms-admin-http', 'mandatory-quality-gate'],
  ]) {
    const job = workflow.slice(
      workflow.indexOf('  ' + first + ':'),
      workflow.indexOf('  ' + last + ':'),
    );
    const prepareStep = job.indexOf('node scripts/prepare-cms-admin.mjs');
    const installStep = job.indexOf('working-directory: .local/cms-admin');
    const checkStep = job.indexOf('npm run typecheck:cms:admin --workspace web');
    assert.ok(prepareStep >= 0 && prepareStep < installStep && installStep < checkStep, first);
  }
});

test('painel HTTP preserva smoke original, loopback, autenticação e cleanup', () => {
  const script = readFileSync(new URL('../ci/cms-admin-http.sh', import.meta.url), 'utf8');
  assert.match(script, /--publish 127\.0\.0\.1:5432:5432/);
  assert.match(script, /ntc_cms_admin_poc/);
  assert.match(script, /setsid node start-admin\.mts/);
  for (const command of ['migrate', 'migrate:status', 'generate:importmap', 'generate:types']) {
    assert.ok(script.includes('timeout 90s node payload-cli.mts ' + command + '\n'));
  }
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
  const model = script.lastIndexOf('timeout 90s node content-model-ci.mts');
  const presentation = script.indexOf('timeout 90s node admin-content-ci.mts');
  const discard = script.indexOf('DROP DATABASE ntc_cms_model_poc');
  assert.ok(model >= 0 && presentation > model && discard > presentation);
  assert.equal(script.match(/timeout 90s node admin-content-ci\.mts/g)?.length, 2);
  const proof = readFileSync(
    new URL('../../experiments/cms-admin/admin-content-ci.mts', import.meta.url),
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
  assert.match(reader, /Object\.hasOwn\(tables, value\)/);
  assert.match(reader, /owner_id = \$2/);
  assert.match(reader, /LIMIT \$4 FOR SHARE/);
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-content-read.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-content-read.mts'"));
  assert.ok(!prepare.includes("'native-content-read.mjs'"));
  const handler = readFileSync(new URL('../../experiments/cms-native-next/native-next-handler.mts', import.meta.url), 'utf8');
  assert.ok(handler.includes("from './native-content-read.mts'"));
  const boundary = readFileSync(
    new URL('../../experiments/cms-identity/native-http-boundary.mts', import.meta.url),
    'utf8',
  );
  assert.match(boundary, /content && !contentReader/);
  assert.match(boundary, /mfa\.authorize\(token, 'admin\.access', undefined, \(client, actor\)/);
});

test('escrita editorial exige fixture integrada, versão e auditoria transacional', () => {
  const script = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  const writer = readFileSync(
    new URL('../../experiments/cms-native-next/native-drafts.mts', import.meta.url),
    'utf8',
  );
  const boundary = readFileSync(
    new URL('../../experiments/cms-identity/native-http-boundary.mts', import.meta.url),
    'utf8',
  );
  const setup = script.indexOf('admin_sql < native-next/native-drafts-ci.sql');
  const integrated = script.indexOf('export NTC_CMS_INTEGRATED_FIXTURE=1');
  assert.ok(integrated >= 0 && setup > integrated);
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-drafts.mts'"));
  assert.ok(!prepare.includes("'native-drafts.mjs'"));
  const runtime = new URL('../../experiments/cms-native-next/', import.meta.url);
  for (const name of ['native-next-handler.mts', 'native-drafts-ci.mjs', 'native-draft-structure-ci.mjs', 'native-media-rights-ci.mjs']) {
    const consumer = readFileSync(new URL(name, runtime), 'utf8');
    assert.ok(consumer.includes("from './native-drafts.mts'"), name);
  }
  assert.match(writer, /ON CONFLICT \(slug\) DO NOTHING/);
  assert.match(writer, /row\.revision !== data\.revision/);
  assert.match(writer, /FOR UPDATE OF e, h, v/);
  assert.match(writer, /await auditSecurity\(client, 'draft\.update'/);
  assert.match(writer, /await auditSecurity\(client, 'draft\.restore'/);
  assert.match(writer, /await auditSecurity\(client, 'draft\.submit'/);
  assert.match(boundary, /draft && !draftWriter/);
  const draftStart = boundary.indexOf('if (draft && draftWriter) {');
  const draftEnd = boundary.indexOf('if (content && contentReader) {', draftStart);
  assert.ok(draftStart >= 0 && draftEnd > draftStart);
  const draftBoundary = boundary.slice(draftStart, draftEnd);
  assert.match(draftBoundary, /mfa\.authorize(?:<[^>]+>)?\(\s*token,\s*action,\s*undefined,\s*\(client, actor, session\)/);
  assert.match(draftBoundary, /const expected = request\.headers\.get\('x-ntc-draft-session'\)/);
  assert.match(draftBoundary, /draftSessionBinding\(\s*mfaContext\.admissionKey,\s*mfaContext\.scope,\s*actor,\s*session,/);
  const mismatch = draftBoundary.indexOf('!matchesDraftSession(expected, binding)');
  const refusal = draftBoundary.indexOf("return { status: 403, body: { error: 'forbidden' } }", mismatch);
  const execute = draftBoundary.indexOf('return draftWriter.run(client, actor, data)');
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
    new URL('../../experiments/cms-native-next/native-media-upload.mts', import.meta.url),
    'utf8',
  );
  const branch = handler.indexOf('if (upload) {');
  assert.ok(handler.includes("from './native-media-upload.mts'"));
  const jsonLimit = handler.indexOf('Number(length) > limit');
  assert.ok(branch > handler.indexOf("headers.get('origin') !== origin"));
  assert.ok(jsonLimit > branch);
  assert.match(upload, /NTC_CMS_INTEGRATED_FIXTURE !== '1'/);
  assert.match(upload, /application\/octet-stream/);
  assert.match(upload, /activeUploads >= 2/);
  const admission = upload.indexOf('admitted = await admitNativeHttp');
  const preflight = upload.indexOf("await mfa.authorize(token, 'media.ingest')");
  const body = upload.indexOf('await readBoundedBody(request');
  const commit = upload.indexOf("mfa.authorize(token, 'media.ingest', undefined");
  assert.ok(admission >= 0 && preflight > admission && body > preflight && commit > body);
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
  assert.equal(webPkg.scripts['typecheck:cms:payload'], 'tsc --project ../.local/cms-foundation/tsconfig.payload-contracts.json && tsc --project ../.local/cms-foundation/native-next/tsconfig.json');
  const config = JSON.parse(readFileSync(new URL('../../experiments/cms-foundation/tsconfig.payload-contracts.json', import.meta.url), 'utf8'));
  for (const key of ['strict', 'noUncheckedIndexedAccess', 'noEmit', 'erasableSyntaxOnly', 'allowImportingTsExtensions'])
    assert.equal(config.compilerOptions[key], true);
  assert.equal(config.compilerOptions.allowJs, false);
  assert.equal(config.compilerOptions.moduleResolution, 'NodeNext');
  assert.equal(config.compilerOptions.jsx, 'react-jsx');
  assert.equal(Object.hasOwn(config.compilerOptions, 'paths'), false);
  const nextConfig = JSON.parse(readFileSync(new URL('../../experiments/cms-native-next/tsconfig.template.json', import.meta.url), 'utf8'));
  assert.equal(nextConfig.extends, '../tsconfig.payload-contracts.json');
  assert.equal(nextConfig.compilerOptions.moduleResolution, 'bundler');
  assert.equal(nextConfig.compilerOptions.strict ?? config.compilerOptions.strict, true);
  assert.equal(nextConfig.compilerOptions.allowJs ?? config.compilerOptions.allowJs, false);
  assert.ok(nextConfig.include.includes('next.config.mts'));
  assert.ok(nextConfig.include.includes('native-import-projection.mts'));
  assert.ok(nextConfig.include.includes('native-adoption-provenance.mts'));
  assert.deepEqual(config.files, ['payload.config.ts', 'smoke.mts', 'ci-persistence.mts', 'content-model-ci.mts', 'admin-content-ci.mts', 'native-payload-types.mts', 'native-totp.mts', 'native-bootstrap.mts', 'native-account-transactions.mts', 'native-session-transactions.mts', 'native-totp-enrollment.mts', 'native-mfa-service.mts', 'native-http-boundary.mts', 'native-next/native-admin-session.mts', 'native-next/native-admin-config.mts', 'native-next/native-media-upload.mts', 'native-next/components/AdminNavigation.tsx', 'native-next/components/ContentRecords.tsx', 'native-next/components/PrivateMediaUpload.tsx', 'native-next/components/MediaRights.tsx', 'native-next/components/DraftBlocks.tsx', 'native-next/branding/Brand.tsx', 'native-next/app/ntc-admin-preview/layout.tsx', 'native-next/app/ntc-admin-preview/page.tsx']);
  const proof = readFileSync(new URL('../../experiments/cms-identity/native-payload-types.mts', import.meta.url), 'utf8');
  assert.match(proof, /import type \{ buildConfig, CollectionConfig \} from 'payload'/);
  assert.match(proof, /Assert<Assignable<Identity, IdentityInput>>/);
  assert.match(proof, /Assert<Assignable<Mfa, IdentityInput>>/);
  assert.match(proof, /RequireAssignable<IdentityInput, MfaProbe>/);
  assert.match(proof, /RequireAssignable<CollectionConfig, PresentedCollection>/);
  assert.match(proof, /RequireAssignable<CollectionConfig, PresentedIdentity>/);
  assert.match(proof, /RequireAssignable<IdentityInput, ContentBoundary>/);
  assert.match(proof, /RequireAssignable<CollectionConfig, ContentCollection>/);
  assert.match(proof, /RequireAssignable<Pick<ConfigInput, keyof AdminContent>, AdminContent>/);
  assert.match(proof, /Assert<Not<Assignable<InvalidField, CollectionConfig\['fields'\]\[number\]>>>/);
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'tsconfig.payload-contracts.json'"));
  assert.ok(prepare.includes("'payload.config.ts'"));
  assert.ok(prepare.includes("'next.config.mts'"));
  const persistence = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  assert.ok(persistence.includes('-f "$target/payload.config.ts"'));
  assert.ok(persistence.includes('-f native-next/next.config.mts'));
  assert.match(prepare, /copyFileSync\(join\(nativeNext, 'tsconfig\.template\.json'\), join\(nativeNextTarget, 'tsconfig\.json'\)\)/);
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

test('build Next/Payload roda na fixture integrada antes da prova de navegação', () => {
  const script = readFileSync(new URL('../ci/cms-persistence.sh', import.meta.url), 'utf8');
  const setup = script.indexOf('admin_sql < native-next/native-drafts-ci.sql');
  const admission = script.indexOf('export NTC_CMS_NATIVE_ADMISSION_KEY=');
  const build = script.indexOf(
    'NODE_ENV=production timeout 180s node node_modules/next/dist/bin/next build native-next',
  );
  const evidence = script.indexOf(
    "[[ -s native-next/.next/BUILD_ID ]]\nmark 'OK: build Next/Payload da fixture integrada aprovado.'",
  );
  const dev = script.indexOf('node node_modules/next/dist/bin/next dev native-next');
  assert.ok(
    setup >= 0 && setup < admission && admission < build && build < evidence && evidence < dev,
  );
});

test('modelo de conteúdo tipado chega à foundation, à fixture Next e às provas de migração', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.match(/'content-model\.mts'/g)?.length, 2);
  const migration = new URL('../../experiments/cms-migration/', import.meta.url);
  const prepareImport = readFileSync(new URL('prepare-import-proof.mjs', migration), 'utf8');
  assert.ok(prepareImport.includes("['cms-content/content-model.mts', 'content-model.mts']"));
  const importConfig = readFileSync(new URL('import-proof.config.mjs', migration), 'utf8');
  assert.ok(importConfig.includes("from './content-model.mts'"));
  const loader = readFileSync(new URL('payload-contract-schema.mjs', migration), 'utf8');
  assert.ok(loader.includes("new URL('../cms-content/content-model.mts', import.meta.url)"));
});

test('apresentação tipada chega à composição administrativa e à navegação nativa', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.match(/^  'collection-presentation\.mts',$/gm)?.length, 2);
  assert.equal(prepare.match(/^  'admin-content-boundary\.mts',$/gm)?.length, 2);
  const root = new URL('../../experiments/', import.meta.url);
  for (const name of ['cms-admin/admin-content-boundary.mts', 'cms-identity/native-http-boundary.mts']) {
    assert.ok(readFileSync(new URL(name, root), 'utf8').includes("from './collection-presentation.mts'"));
  }
  for (const name of ['cms-admin/admin-content-ci.mts', 'cms-native-next/native-admin-config.mts', 'cms-native-next/native-content-read-ci.mjs']) {
    assert.ok(readFileSync(new URL(name, root), 'utf8').includes("from './admin-content-boundary.mts'"));
  }
});

test('TOTP tipado chega à inscrição, às duas fixtures e à prova de framework', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  const identity = new URL('../../experiments/cms-identity/', import.meta.url);
  const enrollment = readFileSync(new URL('native-totp-enrollment.mts', identity), 'utf8');
  const framework = readFileSync(new URL('payload-framework.test.mjs', identity), 'utf8');
  assert.equal(prepare.split("'native-totp-enrollment.mts'").length - 1, 2);
  for (const name of ['native-totp-ci.mjs', 'native-mfa-service.mts', 'payload-framework.test.mjs']) {
    assert.ok(readFileSync(new URL(name, identity), 'utf8').includes("from './native-totp-enrollment.mts'"));
  }
  for (const name of ['native-totp', 'native-totp-envelope']) {
    assert.equal(prepare.split(`'${name}.mts'`).length - 1, 2);
    assert.ok(enrollment.includes(`from './${name}.mts'`));
    assert.ok(framework.includes(`import './${name}.test.mjs'`));
  }
});

test('bootstrap nativo tipado integra as duas fixtures e as provas existentes', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-bootstrap.mts'").length - 1, 2);
  const root = new URL('../../experiments/', import.meta.url);
  for (const name of ['cms-identity/native-bootstrap-ci.mjs', 'cms-identity/payload-framework.test.mjs', 'cms-native-next/native-content-setup-ci.mjs']) {
    assert.ok(readFileSync(new URL(name, root), 'utf8').includes("from './native-bootstrap.mts'"));
  }
});

test('transações de conta tipadas integram ambas as fixtures e a prova de concorrência', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-account-transactions.mts'").length - 1, 2);
  const identity = new URL('../../experiments/cms-identity/', import.meta.url);
  for (const name of ['native-account-ci.mjs', 'native-http-session-ci.mjs', 'payload-framework.test.mjs']) {
    assert.ok(readFileSync(new URL(name, identity), 'utf8').includes("from './native-account-transactions.mts'"));
  }
});

test('transações de sessão tipadas chegam às fixtures e aos consumidores de autenticação', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-session-transactions.mts'").length - 1, 2);
  const root = new URL('../../experiments/', import.meta.url);
  for (const name of ['cms-identity/native-session-ci.mjs', 'cms-identity/native-mfa-service.mts', 'cms-native-next/native-media-upload.mts']) {
    assert.ok(readFileSync(new URL(name, root), 'utf8').includes("from './native-session-transactions.mts'"));
  }
});

test('serviço MFA tipado integra ambas as fixtures e os consumidores HTTP', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.split("'native-mfa-service.mts'").length - 1, 2);
  const root = new URL('../../experiments/', import.meta.url);
  for (const name of ['cms-identity/native-http-boundary.mts', 'cms-identity/native-http-mfa-ci.mjs', 'cms-native-next/native-admin-session.mts', 'cms-native-next/native-media-upload.mts']) {
    assert.ok(readFileSync(new URL(name, root), 'utf8').includes("from './native-mfa-service.mts'"));
  }
});

test('recuperação e marcador MFA tipados integram a preparação e o check', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const identity = new URL('../../experiments/cms-identity/', import.meta.url);
  const recovery = readFileSync(new URL('native-mfa-service.mts', identity), 'utf8');
  const probe = readFileSync(new URL('native-mfa-binding-ci.mjs', identity), 'utf8');
  assert.equal(prepare.split("'native-recovery.mts'").length - 1, 2);
  assert.equal(prepare.split("'native-mfa-binding-boundary.mts'").length - 1, 1);
  assert.ok(recovery.includes("from './native-recovery.mts'"));
  assert.ok(probe.includes("from './native-mfa-binding-boundary.mts'"));
  for (const suite of ['native-recovery', 'native-mfa-binding-boundary']) {
    assert.ok(pkg.scripts['test:cms-identity'].includes(`/cms-identity/${suite}.test.mjs`));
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
  assert.ok(provenance.includes("from './native-dependency-rows.mts'"));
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
  for (const name of ['native-provenance-reader.mts', 'native-adoption-preflight.mts', 'native-import-projection.mts']) {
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
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-provenance.mts', import.meta.url), 'utf8');
  assert.ok(source.includes('indexDependencyLinks(links, dependencies.length)'));
  assert.ok(source.includes('indexDependencyDocuments(categories, categoryIds)'));
  assert.ok(source.includes('indexDependencyDocuments(media, mediaIds)'));
  assert.ok(source.includes('normalizeDependencyMedia(row)'));
  assert.ok(!source.includes('Number(actual[key])'));
});

test('projeção histórica usa o leitor tipado e preserva a prova integrada', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-historical-document-reader.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-historical-document-reader.mts'"));
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-import-projection.mts', import.meta.url), 'utf8');
  assert.ok(source.includes("from './native-historical-document-reader.mts'"));
  assert.ok(source.includes("projectPersistedDocument('entries', doc, definitions)"));
  assert.ok(source.includes("return inspectHistoricalRevisionPair(client, documentId, limits, projectEntry);"));
  const proof = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-provenance-ci.mjs', import.meta.url), 'utf8');
  assert.ok(proof.includes("from './native-import-projection.mts'"));
});

test('relações esperadas usam contrato tipado antes da normalização e da leitura SQL', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-dependency-expectation.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-dependency-expectation.mts'"));
  const source = readFileSync(new URL('../../experiments/cms-native-next/native-adoption-provenance.mts', import.meta.url), 'utf8');
  assert.ok(source.includes("from './native-dependency-expectation.mts'"));
  const validation = source.indexOf('const expectation = prepareDependencyExpectation(input)');
  const normalization = source.indexOf("projectPersistedDocument('entries', intended, definitions)");
  const query = source.indexOf('await readAdoptionProvenanceRows(client, reviewedRecord.id, expectedDocument.id)');
  assert.ok(validation >= 0 && validation < normalization && normalization < query);
});

test('auditoria nativa tipada chega às duas fixtures e ao check obrigatório', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-identity/native-security.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.match(/^  'native-security-events\.mts',$/gm)?.length, 2);
  assert.ok(prepare.includes("join(target, 'cms-identity', 'native-security-events.mts')"));
  assert.ok(!prepare.includes("'native-security-events.mjs'"));
});

test('decisões de mídia tipadas preservam entrada HTTP, prova e preparação', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-media-rights.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-media-rights.mts'"));
  assert.ok(!prepare.includes("'native-media-rights.mjs'"));
  for (const file of ['native-next-handler.mts', 'native-media-rights-ci.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-native-next/' + file, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-media-rights.mts'"));
  }
});

test('admissão tipada preserva a entrada HTTP, a prova e as duas fixtures', () => {
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.match(/^  'native-admission\.mts',$/gm)?.length, 2);
  assert.ok(!prepare.includes("'native-admission.mjs'"));
  for (const file of ['native-http-boundary.mts', 'native-operational-http-ci.mjs', 'native-security.test.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-identity/' + file, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-admission.mts'"));
  }
});

test('ingestão privada tipada preserva upload, prova e preparação', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:workflow-security'].includes('experiments/cms-native-next/native-private-media.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.ok(prepare.includes("'native-private-media.mts'"));
  assert.ok(prepare.includes("'native-media-upload.mts'"));
  assert.ok(!prepare.includes("'native-private-media.mjs'"));
  for (const file of ['native-media-upload.mts', 'native-private-media-ci.mjs']) {
    const consumer = readFileSync(new URL('../../experiments/cms-native-next/' + file, import.meta.url), 'utf8');
    assert.ok(consumer.includes("from './native-private-media.mts'"));
  }
});

test('ambiente tipado preserva a preparação da foundation e a validação do Next', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts['test:cms-foundation'].includes('experiments/cms-native-next/native-next-environment.test.mjs'));
  const prepare = readFileSync(new URL('../prepare-cms-foundation.mjs', import.meta.url), 'utf8');
  assert.equal(prepare.match(/^  'environment\.mts',$/gm)?.length, 2);
  assert.ok(prepare.includes("join(target, 'cms-foundation', 'environment.mts')"));
  assert.ok(prepare.includes("'native-next-environment.mts'"));
  assert.ok(!prepare.includes("'environment.mjs'"));
  assert.ok(!prepare.includes("'native-next-environment.mjs'"));
});
