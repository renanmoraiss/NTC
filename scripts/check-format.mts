import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { checkExitCode, diffLocations } from './format-diagnostics.mts';

type FormatPorts = {
  check(): { status: number | null };
  list(): { status: number | null; stdout: string };
  loadFormatter(): Promise<{
    resolveConfig(file: string, options: { editorconfig: true }): Promise<object | null>;
    format(source: string, options: { filepath: string }): Promise<string>;
  }>;
  setExitCode(code: number): void;
  log(message: string): void;
};

function insideRoot(root: string, file: string): boolean {
  const name = relative(root, file);
  return Boolean(name) && !isAbsolute(name) && name.split(sep)[0] !== '..';
}

// Additional diagnostics cannot turn a failed formatting check into success.
export async function runFormatCheck(root: string, ports: FormatPorts): Promise<void> {
  const check = ports.check();
  ports.setExitCode(checkExitCode(check));
  if (check.status !== 1) return;

  try {
    const prettier = await ports.loadFormatter();
    const list = ports.list();
    if (list.status !== 1) throw new Error('Lista de formatação indisponível.');
    for (const name of list.stdout.split(/\r?\n/).filter(Boolean)) {
      const file = realpathSync(resolve(root, name));
      if (!insideRoot(root, file)) throw new Error('Arquivo fora da raiz.');
      const before = readFileSync(file, 'utf8');
      const config = await prettier.resolveConfig(file, { editorconfig: true });
      const after = await prettier.format(before, { ...config, filepath: file });
      const locations = diffLocations(before, after);
      ports.log('Formatação: ' + JSON.stringify(name));
      for (const location of locations) ports.log(location);
    }
  } catch {
    ports.log('Diagnóstico adicional indisponível; reprovação do Prettier preservada.');
  }
}
