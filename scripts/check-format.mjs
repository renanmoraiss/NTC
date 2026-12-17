import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFormatCheck } from './check-format.mts';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const cli = join(root, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
await runFormatCheck(root, {
  check: () => spawnSync(process.execPath, [cli, '--check', '.'], { cwd: root, stdio: 'inherit' }),
  list: () =>
    spawnSync(process.execPath, [cli, '--list-different', '.'], { cwd: root, encoding: 'utf8' }),
  loadFormatter: () => import('prettier'),
  setExitCode: (code) => {
    process.exitCode = code;
  },
  log: (message) => console.error(message),
});
