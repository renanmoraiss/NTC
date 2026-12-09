import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReport, renderMarkdown, stages } from './postgres-evidence.mjs';

export function verifyEvidence(json, markdown, environment, nodeVersion) {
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

function main() {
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
