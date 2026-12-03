import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = join(root, 'experiments', 'cms-foundation');
const target = join(root, '.local', 'cms-foundation');
const [major, minor, patch] = process.versions.node.split('.').map(Number);

if (major !== 24 || minor < 22 || (minor === 22 && patch < 3)) {
  throw new Error('A PoC exige Node 24.22.3 ou versão posterior da linha 24.');
}
if (existsSync(target)) {
  throw new Error('A pasta local já existe. Preserve o lockfile e as migrações antes de recriar.');
}

mkdirSync(target, { recursive: true });
for (const name of [
  'environment.mjs',
  'environment.test.mjs',
  'payload.config.js',
  'smoke.mjs',
  'tsconfig.json',
  '.env.example',
]) {
  copyFileSync(join(source, name), join(target, name));
}
copyFileSync(join(source, 'package.template.json'), join(target, 'package.json'));
console.log('PoC preparada em .local/cms-foundation. Nenhuma dependência instalada.');
