import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkExitCode, diffLocations } from './format-diagnostics.mjs';

function insideRoot(root, file) {
  const name = relative(root, file);
  return Boolean(name) && !isAbsolute(name) && name.split(sep)[0] !== '..';
}

async function main() {
  const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
  const cli = join(root, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
  const run = (args, options) =>
    spawnSync(process.execPath, [cli, ...args], { cwd: root, ...options });
  const check = run(['--check', '.'], { stdio: 'inherit' });
  process.exitCode = checkExitCode(check);
  if (check.status !== 1) return;

  try {
    const prettier = await import('prettier');
    const list = run(['--list-different', '.'], { encoding: 'utf8' });
    if (list.status !== 1) throw new Error('Lista de formatação indisponível.');
    for (const name of list.stdout.split(/\r?\n/).filter(Boolean)) {
      const file = realpathSync(resolve(root, name));
      if (!insideRoot(root, file)) throw new Error('Arquivo fora da raiz.');
      const before = readFileSync(file, 'utf8');
      const config = await prettier.resolveConfig(file, { editorconfig: true });
      const after = await prettier.format(before, { ...config, filepath: file });
      const locations = diffLocations(before, after);
      console.error('Formatação: ' + JSON.stringify(name));
      for (const location of locations) console.error(location);
    }
  } catch {
    console.error('Diagnóstico adicional indisponível; reprovação do Prettier preservada.');
  }
}

await main();
