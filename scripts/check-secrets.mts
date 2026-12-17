import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { resolve, relative } from 'node:path';

// When a clean ZIP is used without .git, inspect the exported tree instead.
function treeFiles(root: string, dir: string): string[] {
  const found: string[] = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (
      ['.git', 'node_modules', '.next', 'dist', 'build', 'playwright-report', 'test-results'].includes(
        item.name,
      )
    ) {
      continue;
    }
    const path = resolve(dir, item.name);
    if (item.isDirectory()) found.push(...treeFiles(root, path));
    else if (item.isFile()) found.push(relative(root, path).replaceAll('\\', '/'));
  }
  return found;
}

const patterns: readonly (readonly [string, RegExp])[] = [
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ['aws-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['openai-key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{40,}\b/],
];

export function scanSecrets(root: string): { fileCount: number; findings: string[] } {
  let files: string[];
  try {
    files = execFileSync(
      'git',
      [
        '-c',
        `safe.directory=${root.replaceAll('\\', '/')}`,
        '-C',
        root,
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
      .split('\0')
      .filter(Boolean);
  } catch {
    files = treeFiles(root, root);
  }
  const findings: string[] = [];
  const uniqueFiles = new Set(files);
  for (const file of uniqueFiles) {
    if (file.startsWith('.codex/') || /\.(png|jpe?g|webp|woff2|pdf|ico)$/i.test(file)) continue;
    if (
      /(?:^|\/)(?:\.env(?:\..+)?|credentials|id_rsa|id_ed25519)$/.test(file) &&
      !file.endsWith('.env.example')
    )
      findings.push(`${file}: forbidden-secret-file`);
    const path = resolve(root, file);
    let data: string;
    try {
      if (statSync(path).size > 2_000_000) continue;
      data = readFileSync(path, 'utf8');
    } catch {
      continue;
    }
    for (const [name, pattern] of patterns) if (pattern.test(data)) findings.push(`${file}: ${name}`);
  }
  return { fileCount: uniqueFiles.size, findings };
}

export function runSecretsCheck(): void {
  const { fileCount, findings } = scanSecrets(resolve(import.meta.dirname, '..'));
  if (findings.length) {
    console.error('Possíveis segredos encontrados (valores omitidos):\n' + findings.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(
      `Verificação de padrões de segredos: ${fileCount} arquivos inspecionados; nenhum achado. Não substitui auditoria de segurança.`,
    );
  }
}
