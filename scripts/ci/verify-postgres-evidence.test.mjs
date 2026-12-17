import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReport, renderMarkdown, stages } from './postgres-evidence.mjs';
import { verifyEvidence } from './verify-postgres-evidence.mjs';

const environment = {
  GITHUB_EVENT_NAME: 'pull_request',
  GITHUB_REPOSITORY: 'example/project',
  GITHUB_SHA: 'a'.repeat(40),
  GITHUB_RUN_ID: '123',
  GITHUB_RUN_ATTEMPT: '2',
  NTC_PR_HEAD_SHA: 'b'.repeat(40),
  NTC_PR_BASE_SHA: 'c'.repeat(40),
};
const nodeVersion = 'v24.23.0';
const report = buildReport({
  journal: stages.map(([id]) => id).join('\n') + '\n',
  outcome: 'success',
  environment,
  nodeVersion,
});
const json = JSON.stringify(report, null, 2) + '\n';
const markdown = renderMarkdown(report);

test('aceita os dois relatórios completos da execução atual', () => {
  assert.doesNotThrow(() => verifyEvidence(json, markdown, environment, nodeVersion));
});

test('rejeita evidências de outra execução, tentativa ou commit', () => {
  for (const [key, value] of [
    ['GITHUB_RUN_ID', '124'],
    ['GITHUB_RUN_ATTEMPT', '3'],
    ['GITHUB_SHA', 'd'.repeat(40)],
    ['NTC_PR_HEAD_SHA', 'd'.repeat(40)],
    ['NTC_PR_BASE_SHA', 'd'.repeat(40)],
  ]) {
    assert.throws(() =>
      verifyEvidence(json, markdown, { ...environment, [key]: value }, nodeVersion),
    );
  }
});

test('rejeita relatório incompleto ou campo arbitrário, sem reproduzir o conteúdo', () => {
  for (const changed of [
    { ...report, status: 'failure' },
    { ...report, counts: { ...report.counts, observedLocks: 11 } },
    { ...report, unexpected: 'sensitive-sentinel' },
  ]) {
    assert.throws(
      () =>
        verifyEvidence(JSON.stringify(changed, null, 2) + '\n', markdown, environment, nodeVersion),
      (error) => !error.message.includes('sensitive-sentinel'),
    );
  }
});

test('rejeita Markdown adulterado ou ausente', () => {
  assert.throws(() => verifyEvidence(json, '', environment, nodeVersion));
  assert.throws(() => verifyEvidence(json, markdown + 'extra', environment, nodeVersion));
});

test('a verificação exige representação textual exata, sem coerção', () => {
  for (const value of [Buffer.from(json), JSON.parse(json), json.trimEnd()]) {
    assert.throws(() => verifyEvidence(value, markdown, environment, nodeVersion));
  }
  assert.throws(() => verifyEvidence(json, Buffer.from(markdown), environment, nodeVersion));
});
