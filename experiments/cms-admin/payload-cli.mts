import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { readAdminEnvironment } from './environment.mts';

readAdminEnvironment();

const command = process.argv[2];
const allowed = new Set(['migrate', 'migrate:status', 'generate:importmap', 'generate:types']);

if (command === undefined || !allowed.has(command) || process.argv.length !== 3) {
  throw new Error('Comando Payload nao autorizado.');
}

const root = import.meta.dirname;

const result = spawnSync(
  process.execPath,
  [resolve(root, 'node_modules/payload/bin.js'), command],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      PAYLOAD_CONFIG_PATH: resolve(root, 'payload.config.js'),
    },
  },
);

if (result.error) {
  console.error('Falha ao executar o CLI do Payload.');
}

process.exitCode = result.status ?? 1;
