import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildReport,
  renderMarkdown,
  stages,
  type EvidenceEnvironment,
} from './postgres-evidence.mts';

export function verifyEvidence(
  json: string,
  markdown: string,
  environment: EvidenceEnvironment,
  nodeVersion: unknown,
): void {
  // Reconstituir o relatório esperado de sucesso, sem usar o journal nem os valores do arquivo.
  const expected = buildReport({
    journal: stages.map(([id]) => id).join('\n') + '\n',
    outcome: 'success',
    environment,
    nodeVersion,
  });
  assert.ok(
    json === JSON.stringify(expected, null, 2) + '\n',
    'JSON PostgreSQL divergente do contrato de sucesso.',
  );
  assert.ok(markdown === renderMarkdown(expected), 'Markdown PostgreSQL divergente.');
}

export function runVerifyPostgresEvidence(): void {
  if (
    process.env.CI !== 'true' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.RUNNER_OS !== 'Linux' ||
    !process.env.RUNNER_TEMP
  ) {
    throw new Error('Verificador exclusivo do CI hospedado.');
  }
  const path = join(process.env.RUNNER_TEMP, 'ntc-postgres-report');
  verifyEvidence(
    readFileSync(join(path, 'report.json'), 'utf8'),
    readFileSync(join(path, 'report.md'), 'utf8'),
    process.env,
    process.version,
  );
  console.log('OK: relatórios PostgreSQL completos, rastreáveis e sem campos adicionais.');
}
