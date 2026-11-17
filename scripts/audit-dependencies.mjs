#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  POLICY,
  assessFullAudit,
  assessProductionAudit,
} from './security/picomatch-risk-policy.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const lockfile = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));

function runAudit(extraArgs) {
  const npmCli = process.env.npm_execpath;
  const command = npmCli ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const args = npmCli
    ? [npmCli, 'audit', '--json', ...extraArgs]
    : ['audit', '--json', ...extraArgs];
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
  return report;
}

try {
  const production = runAudit(['--omit=dev']);
  const runtime = assessProductionAudit(production);
  if (!runtime.safe) {
    throw new Error('AUDITORIA DE PRODUÇÃO BLOQUEADA: ' + runtime.failures.join('; '));
  }

  const full = runAudit([]);
  const check = assessFullAudit(full, lockfile);
  if (!check.accepted) {
    throw new Error('AUDITORIA COMPLETA BLOQUEADA: ' + check.failures.join('; '));
  }

  if (check.clean) {
    console.log('AUDITORIA LIMPA: nenhuma vulnerabilidade registrada no npm audit.');
    console.log('A exceção antiga pode ser removida em um próximo PR.');
  } else {
    console.warn('ATENÇÃO: exceção TEMPORÁRIA de risco, não correção da vulnerabilidade.');
    console.warn('Aviso permitido: ' + POLICY.advisory + ' (ReDoS, somente dependências dev).');
    console.warn(
      'Total de metavulnerabilidades propagadas: ' + Object.keys(full.vulnerabilities).length,
    );
    console.warn('Validade até: ' + POLICY.expiresAt + '. Após a data, CI BLOQUEIA.');
    console.warn('Issue de rastreamento: https://github.com/renanmoraiss/NTC-Website/issues/17');
    console.warn('Novos avisos, versões ou dependências de produção continuam BLOQUEADOS.');
  }
} catch (error) {
  console.error(String(error instanceof Error ? error.message : error));
  process.exitCode = 1;
}
