#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assessAudit } from './security/audit-policy.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

function runAudit(extraArgs) {
  const npmCli = process.env.npm_execpath;
  const command = npmCli ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const args = npmCli
    ? [npmCli, 'audit', '--json', '--audit-level=info', ...extraArgs]
    : ['audit', '--json', '--audit-level=info', ...extraArgs];
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 12 * 1024 * 1024,
    timeout: 120000,
    shell: !npmCli && process.platform === 'win32',
  });
  if (result.error || ![0, 1].includes(result.status)) {
    throw new Error(
      'npm audit não pôde concluir: ' +
        String(result.error || result.stderr || 'código ' + result.status),
    );
  }
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    throw new Error('npm audit retornou resposta não JSON: ' + result.stderr);
  }
  if (report.error) {
    throw new Error('Erro do registry npm na auditoria: ' + JSON.stringify(report.error));
  }
  return { report, status: result.status };
}

function requireCleanAudit(label, args) {
  const { report, status } = runAudit(args);
  const check = assessAudit(report);
  if (!check.safe || status !== 0) {
    const details = [...check.failures, 'status npm: ' + status].join('; ');
    throw new Error(label + ' BLOQUEADA: ' + details);
  }
}

try {
  requireCleanAudit('AUDITORIA DE PRODUÇÃO', ['--omit=dev']);
  requireCleanAudit('AUDITORIA COMPLETA', []);
  console.log('AUDITORIA LIMPA: nenhuma vulnerabilidade registrada no npm audit.');
} catch (error) {
  console.error(String(error instanceof Error ? error.message : error));
  process.exitCode = 1;
}
