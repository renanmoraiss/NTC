import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const stages = Object.freeze([
  ['network', 'Isolamento do contêiner'],
  ['server', 'PostgreSQL 18.7 e conexão TCP'],
  ['owner', 'Proprietário sem privilégios administrativos'],
  ['database-acl', 'ACL inicial do banco'],
  ['wrong-password', 'Rejeição de senha incorreta'],
  ['role-denial', 'Operação administrativa recusada'],
  ['migration-001', 'Migration 001 e testes'],
  ['migration-002', 'Migration 002 e testes'],
  ['migration-003', 'Migration 003 e testes'],
  ['capability-acl', 'Roles e grants persistidos'],
  ['migration-004', 'Migration 004 e testes MFA'],
  ['migration-005', 'Migration 005 e testes de desafios MFA'],
  ['migration-006', 'Migration 006 e testes de capacidades MFA'],
  ['migration-007', 'Migration 007 e testes de registro de chaves'],
  ['migration-008', 'Migration 008 e testes de inscrição MFA'],
  ['migration-009', 'Migration 009 e testes de recuperação de chaves'],
  ['migration-010', 'Migration 010 e identidade criptográfica na verificação'],
  ['concurrency', 'Vinte e sete cenários e bloqueios reais'],
  ['mfa-verifier', 'Seis verificações criptográficas integradas'],
  ['mfa-enrollment-service', 'Três verificações de inscrição Node integrada'],
  ['mfa-key-reconciliation', 'Três verificações de reconciliação externa integrada'],
  ['empty-schema', 'Estado original vazio'],
  ['temporary-schema', 'Ausência de esquemas temporários'],
  ['authority-metadata', 'Banco independente de metadados e seis grupos SQL'],
  ['authority-restart', 'Persistência da autoridade após reinicialização'],
  ['authority-capabilities', 'Migration de capacidades e quatro grupos SQL'],
  ['authority-login-denials', 'Três logins e dezenove negações reais de privilégios'],
  ['authority-adapter', 'Quatro verificações do adaptador durável integrado'],
  ['authority-provider', 'Três verificações do provedor criptográfico experimental'],
  ['authority-mfa-service', 'Três verificações de inscrição e prova com provedor'],
  ['authority-provider-operations', 'Timeout e descarte de decifragem tardia'],
  ['cleanup', 'Remoção do contêiner e volumes'],
] as const);

export type EvidenceEnvironment = Readonly<Record<string, unknown>>;
type ReportInput = {
  journal: string;
  outcome: unknown;
  environment: EvidenceEnvironment;
  nodeVersion: unknown;
};
type Metadata = {
  repository: string;
  event: string;
  testedSha: string;
  runId: string;
  runAttempt: string;
  node: string;
  prHeadSha: string | null;
  prBaseSha: string | null;
};

function requireMatch(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new Error('Metadado de CI inválido.');
  }
  return value;
}

export function buildReport({ journal, outcome, environment, nodeVersion }: ReportInput) {
  const event = requireMatch(environment.GITHUB_EVENT_NAME, /^(pull_request|push)$/);
  const metadata: Metadata = {
    repository: requireMatch(environment.GITHUB_REPOSITORY, /^[\w.-]+\/[\w.-]+$/),
    event,
    testedSha: requireMatch(environment.GITHUB_SHA, /^[a-f0-9]{40}$/),
    runId: requireMatch(environment.GITHUB_RUN_ID, /^[1-9][0-9]*$/),
    runAttempt: requireMatch(environment.GITHUB_RUN_ATTEMPT, /^[1-9][0-9]*$/),
    node: requireMatch(nodeVersion, /^v24\.\d+\.\d+$/),
    prHeadSha: null,
    prBaseSha: null,
  };
  if (event === 'pull_request') {
    metadata.prHeadSha = requireMatch(environment.NTC_PR_HEAD_SHA, /^[a-f0-9]{40}$/);
    metadata.prBaseSha = requireMatch(environment.NTC_PR_BASE_SHA, /^[a-f0-9]{40}$/);
  }
  const executionOutcome = requireMatch(outcome, /^(success|failure|cancelled|skipped)$/);

  // Somente um prefixo ordenado dos marcos fixos é aceito.
  // A limpeza pode ocorrer após uma falha em qualquer etapa.
  const lines = journal === '' ? [] : journal.replace(/\n$/, '').split('\n');
  const cleaned = lines.at(-1) === 'cleanup';
  const completed = cleaned ? lines.slice(0, -1) : lines;
  const valid =
    completed.length < stages.length && completed.every((id, index) => id === stages[index]?.[0]);
  const complete = valid && cleaned && completed.length === stages.length - 1;
  const status =
    !valid || (executionOutcome === 'success' && !complete) ? 'invalid' : executionOutcome;

  // Nunca incluir texto do journal, stderr, SQL, identificadores de fixtures ou env integral.
  const passed = new Set(valid ? [...completed, ...(cleaned ? ['cleanup'] : [])] : []);
  const checks = stages.map(([id, label]) => ({
    id,
    label,
    status: passed.has(id) ? 'passed' : 'not-confirmed',
  }));
  const migrationIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const migrationStage = (n: number) => 'migration-' + String(n).padStart(3, '0');
  const migrations = migrationIds.filter((n) => passed.has(migrationStage(n))).length;
  const authorityMetadata = Number(passed.has('authority-metadata'));
  const authorityCapabilities = Number(passed.has('authority-capabilities'));
  return {
    schemaVersion: 1,
    scope: 'postgres-infrastructure',
    ...metadata,
    status,
    executionOutcome,
    journalValid: valid,
    postgresVersion: passed.has('server') ? '18.7' : null,
    checks,
    counts: {
      migrations,
      sqlGroups:
        (passed.has('migration-001') ? 9 : 0) +
        (passed.has('migration-002') ? 7 : 0) +
        (passed.has('migration-003') ? 6 : 0) +
        (passed.has('migration-004') ? 6 : 0) +
        (passed.has('migration-005') ? 6 : 0) +
        (passed.has('migration-006') ? 7 : 0) +
        (passed.has('migration-007') ? 6 : 0) +
        (passed.has('migration-008') ? 6 : 0) +
        (passed.has('migration-009') ? 6 : 0) +
        (passed.has('migration-010') ? 4 : 0),
      expectedRejections: migrations * 3,
      migrationStateChecks: migrations,
      concurrencyScenarios: passed.has('concurrency') ? 27 : 0,
      observedLocks: passed.has('concurrency') ? 27 : 0,
      keyRegistryConcurrencyScenarios: passed.has('concurrency') ? 3 : 0,
      enrollmentConcurrencyScenarios: passed.has('concurrency') ? 2 : 0,
      keyRecoveryConcurrencyScenarios: passed.has('concurrency') ? 2 : 0,
      mfaIntegrationScenarios: passed.has('mfa-verifier') ? 6 : 0,
      enrollmentServiceScenarios: passed.has('mfa-enrollment-service') ? 3 : 0,
      keyReconciliationScenarios: passed.has('mfa-key-reconciliation') ? 3 : 0,
      authorityMigrations: authorityMetadata + authorityCapabilities,
      authoritySqlGroups: authorityMetadata * 6 + authorityCapabilities * 4,
      authorityRejections: (authorityMetadata + authorityCapabilities) * 3,
      authorityLoginDenials: passed.has('authority-login-denials') ? 19 : 0,
      authorityRestartChecks: passed.has('authority-restart') ? 1 : 0,
      authorityAdapterScenarios: passed.has('authority-adapter') ? 4 : 0,
      authorityAdapterConcurrentScenarios: passed.has('authority-adapter') ? 2 : 0,
      authorityAdapterObservedLocks: passed.has('authority-adapter') ? 1 : 0,
      authorityProviderScenarios: passed.has('authority-provider') ? 3 : 0,
      authorityMfaServiceScenarios: passed.has('authority-mfa-service') ? 3 : 0,
      authorityMfaServiceConcurrentScenarios: passed.has('authority-mfa-service') ? 1 : 0,
      authorityProviderOperationScenarios: passed.has('authority-provider-operations') ? 1 : 0,
    },
  };
}

export type PostgresEvidenceReport = ReturnType<typeof buildReport>;

export function renderMarkdown(report: PostgresEvidenceReport): string {
  return [
    '# PostgreSQL — evidências de homologação',
    '',
    'Escopo: somente o job PostgreSQL infrastructure (Linux).',
    '',
    '- Resultado: ' + report.status,
    '- Execução: ' + report.runId + ' / tentativa ' + report.runAttempt,
    '- Commit testado: ' + report.testedSha,
    '- Head do PR: ' + (report.prHeadSha ?? 'não aplicável'),
    '- Base do PR: ' + (report.prBaseSha ?? 'não aplicável'),
    '- Node: ' + report.node,
    '- PostgreSQL: ' + (report.postgresVersion ?? 'não confirmado'),
    '',
    '| Verificação | Resultado |',
    '| --- | --- |',
    ...report.checks.map((check) => '| ' + check.label + ' | ' + check.status + ' |'),
    '',
    'Contagens confirmadas:',
    '',
    ...Object.entries(report.counts).map(([key, count]) => '- ' + key + ': ' + count),
    '',
    'Etapas não confirmadas não equivalem a aprovação. Consulte os logs do CI para diagnóstico.',
    '',
  ].join('\n');
}

export function runPostgresEvidence(): void {
  if (
    process.env.CI !== 'true' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.RUNNER_OS !== 'Linux' ||
    !process.env.RUNNER_TEMP ||
    !process.env.GITHUB_STEP_SUMMARY
  ) {
    throw new Error('Relatório exclusivo do CI hospedado.');
  }
  const journalPath = join(process.env.RUNNER_TEMP, 'ntc-postgres-journal.txt');
  const reportPath = join(process.env.RUNNER_TEMP, 'ntc-postgres-report');
  const report = buildReport({
    journal: existsSync(journalPath) ? readFileSync(journalPath, 'utf8') : '',
    outcome: process.env.NTC_POSTGRES_OUTCOME,
    environment: process.env,
    nodeVersion: process.version,
  });
  mkdirSync(reportPath, { mode: 0o700, recursive: true });
  const markdown = renderMarkdown(report);
  writeFileSync(join(reportPath, 'report.json'), JSON.stringify(report, null, 2) + '\n', {
    mode: 0o600,
  });
  writeFileSync(join(reportPath, 'report.md'), markdown, { mode: 0o600 });
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, markdown, { flag: 'a' });
  if (report.status === 'invalid') process.exitCode = 1;
}
