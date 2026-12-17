import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function diffLocations(before: string, after: string): string[] {
  if (before === after) return [];
  const temporary = mkdtempSync(join(tmpdir(), 'ntc-format-'));
  try {
    const actual = join(temporary, 'actual');
    const expected = join(temporary, 'expected');
    writeFileSync(actual, before, { mode: 0o600 });
    writeFileSync(expected, after, { mode: 0o600 });
    const args = ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '-U0'];
    const diff = spawnSync('git', [...args, actual, expected], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    if (diff.status !== 1) throw new Error('Diff de formatação indisponível.');
    // Somente intervalos numéricos; nunca reproduzir conteúdo ou contexto da linha.
    const locations = diff.stdout.match(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/gm) ?? [];
    if (!locations.length) throw new Error('Diff de formatação sem intervalos.');
    return locations;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function checkExitCode(result: { status?: unknown }): number {
  const status = result.status;
  return typeof status === 'number' && Number.isInteger(status) ? status : 1;
}
