import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readAdminEnvironment } from './environment.mts';

readAdminEnvironment();
const require = createRequire(import.meta.url);
const child = spawn(
  process.execPath,
  [require.resolve('next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3200'],
  { stdio: 'inherit', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } },
);
child.on('error', () => {
  console.error('Não foi possível iniciar o Next.js experimental.');
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
