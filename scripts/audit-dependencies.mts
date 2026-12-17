import {
  spawnSync,
  type SpawnSyncOptionsWithStringEncoding,
  type SpawnSyncReturns,
} from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assessAudit } from './security/audit-policy.mts';

type AuditContext = {
  root: string;
  npmCli: string | undefined;
  execPath: string;
  platform: NodeJS.Platform;
};
type AuditSpawn = (
  command: string,
  args: string[],
  options: SpawnSyncOptionsWithStringEncoding,
) => Pick<SpawnSyncReturns<string>, 'status' | 'stdout' | 'stderr' | 'error'>;

function runAudit(context: AuditContext, extraArgs: string[], execute: AuditSpawn) {
  const { root, npmCli, execPath, platform } = context;
  const command = npmCli ? execPath : platform === 'win32' ? 'npm.cmd' : 'npm';
  const args = npmCli
    ? [npmCli, 'audit', '--json', '--audit-level=info', ...extraArgs]
    : ['audit', '--json', '--audit-level=info', ...extraArgs];
  const result = execute(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 12 * 1024 * 1024,
    timeout: 120000,
    shell: !npmCli && platform === 'win32',
  });
  if (result.error || (result.status !== 0 && result.status !== 1)) {
    throw new Error(
      'npm audit não pôde concluir: ' +
        String(result.error || result.stderr || 'código ' + result.status),
    );
  }
  let report: unknown;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    throw new Error('npm audit retornou resposta não JSON: ' + result.stderr);
  }
  if (typeof report === 'object' && report !== null && 'error' in report && report.error) {
    throw new Error('Erro do registry npm na auditoria: ' + JSON.stringify(report.error));
  }
  return { report, status: result.status };
}

// Only trusted command bindings; the audit policy checks untrusted JSON.
export function runDependencyAudits(context: AuditContext, execute: AuditSpawn = spawnSync): void {
  function requireCleanAudit(label: string, args: string[]) {
    const { report, status } = runAudit(context, args, execute);
    const check = assessAudit(report);
    if (!check.safe || status !== 0) {
      const details = [...check.failures, 'status npm: ' + status].join('; ');
      throw new Error(label + ' BLOQUEADA: ' + details);
    }
  }
  requireCleanAudit('AUDITORIA DE PRODUÇÃO', ['--omit=dev']);
  requireCleanAudit('AUDITORIA COMPLETA', []);
}

export function runDependencyAuditCli(): void {
  try {
    runDependencyAudits({
      root: fileURLToPath(new URL('../', import.meta.url)),
      npmCli: process.env.npm_execpath,
      execPath: process.execPath,
      platform: process.platform,
    });
    console.log('AUDITORIA LIMPA: nenhuma vulnerabilidade registrada no npm audit.');
  } catch (error) {
    console.error(String(error instanceof Error ? error.message : error));
    process.exitCode = 1;
  }
}
