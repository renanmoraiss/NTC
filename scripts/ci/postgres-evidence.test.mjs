import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReport, renderMarkdown, stages } from './postgres-evidence.mjs';

const environment = {
  GITHUB_EVENT_NAME: 'pull_request',
  GITHUB_REPOSITORY: 'example/project',
  GITHUB_SHA: 'a'.repeat(40),
  GITHUB_RUN_ID: '123',
  GITHUB_RUN_ATTEMPT: '2',
  NTC_PR_HEAD_SHA: 'b'.repeat(40),
  NTC_PR_BASE_SHA: 'c'.repeat(40),
};

const complete = stages.map(([id]) => id).join('\n') + '\n';
const report = (journal, outcome = 'success', env = environment) =>
  buildReport({ journal, outcome, environment: env, nodeVersion: 'v24.23.0' });

test('relatório completo distingue commit testado e head do PR', () => {
  const result = report(complete);
  assert.equal(result.status, 'success');
  assert.equal(result.testedSha, environment.GITHUB_SHA);
  assert.equal(result.prHeadSha, environment.NTC_PR_HEAD_SHA);
  assert.equal(result.prBaseSha, environment.NTC_PR_BASE_SHA);
  assert.equal(result.runAttempt, '2');
  assert.equal(result.postgresVersion, '18.7');
  assert.deepEqual(result.counts, {
    migrations: 10,
    sqlGroups: 63,
    expectedRejections: 30,
    migrationStateChecks: 10,
    concurrencyScenarios: 27,
    observedLocks: 27,
    keyRegistryConcurrencyScenarios: 3,
    enrollmentConcurrencyScenarios: 2,
    keyRecoveryConcurrencyScenarios: 2,
    mfaIntegrationScenarios: 6,
    enrollmentServiceScenarios: 3,
    keyReconciliationScenarios: 3,
    authorityMigrations: 2,
    authoritySqlGroups: 10,
    authorityRejections: 6,
    authorityLoginDenials: 19,
    authorityRestartChecks: 1,
    authorityAdapterScenarios: 4,
    authorityAdapterConcurrentScenarios: 2,
    authorityAdapterObservedLocks: 1,
    authorityProviderScenarios: 3,
    authorityMfaServiceScenarios: 3,
    authorityMfaServiceConcurrentScenarios: 1,
    authorityProviderOperationScenarios: 1,
  });
  assert.ok(result.checks.every((check) => check.status === 'passed'));
});

test('falha intermediária conserva apenas etapas confirmadas e cleanup', () => {
  const result = report('network\nserver\ncleanup\n', 'failure');
  assert.equal(result.status, 'failure');
  assert.equal(result.counts.migrations, 0);
  assert.equal(result.counts.observedLocks, 0);
  assert.equal(result.checks.at(-1).status, 'passed');
  assert.equal(result.checks[2].status, 'not-confirmed');
});

test('sucesso incompleto é inválido, inclusive ausência de cleanup', () => {
  for (const journal of ['', 'network\ncleanup\n', complete.replace('cleanup\n', '')]) {
    assert.equal(report(journal).status, 'invalid');
  }
});

test('journal inválido não publica conteúdo arbitrário nem contagens', () => {
  const sentinel = 'arbitrary-sensitive-value';
  for (const journal of [
    'server\n',
    'network\nnetwork\n',
    'cleanup\nnetwork\n',
    'network\n' + sentinel + '\n',
    complete + 'cleanup\n',
  ]) {
    const result = report(journal, 'failure');
    assert.equal(result.status, 'invalid');
    assert.equal(result.counts.sqlGroups, 0);
    assert.ok(!JSON.stringify(result).includes(sentinel));
    assert.ok(!renderMarkdown(result).includes(sentinel));
  }
});

test('skip e cancelamento não são aprovados', () => {
  for (const outcome of ['skipped', 'cancelled', 'failure']) {
    assert.equal(report('', outcome).status, outcome);
  }
  assert.equal(report(complete, 'failure').status, 'failure');
});

test('push não inventa metadados de PR e ignora ambiente sensível', () => {
  const result = report(complete, 'success', {
    ...environment,
    GITHUB_EVENT_NAME: 'push',
    PGPASSWORD: 'arbitrary-sensitive-value',
  });
  assert.equal(result.prHeadSha, null);
  assert.equal(result.prBaseSha, null);
  assert.ok(!JSON.stringify(result).includes('arbitrary-sensitive-value'));
  assert.ok(renderMarkdown(result).includes('não aplicável'));
});

test('rejeita metadados de rastreabilidade inválidos', () => {
  for (const key of Object.keys(environment)) {
    assert.throws(() => report(complete, 'success', { ...environment, [key]: 'bad value' }));
  }
  assert.throws(() => report(complete, 'unknown'));
});

test('metadados e resultado não textuais não são convertidos em evidências', () => {
  for (const value of [undefined, null, 123, true, {}, ['success']]) {
    assert.throws(
      () => buildReport({ journal: complete, outcome: value, environment, nodeVersion: 'v24.23.0' }),
      /Metadado de CI inválido/,
    );
    assert.throws(
      () => report(complete, 'success', { ...environment, GITHUB_RUN_ID: value }),
      /Metadado de CI inválido/,
    );
  }
});
