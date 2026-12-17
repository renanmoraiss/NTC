import { copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [major, minor, patch] = process.versions.node.split('.').map(Number);
if (major !== 24 || minor < 22 || (minor === 22 && patch < 3)) {
  throw new Error('Node 24.22.3 or later in line 24 required.');
}
const root = resolve(import.meta.dirname, '../..');
const target = join(root, '.local', 'cms-import-proof');
mkdirSync(join(root, '.local'), { recursive: true });
mkdirSync(target);
mkdirSync(join(target, 'import-migrations'));
const files = [
  ['cms-foundation/package.template.json', 'package.json'],
  ['cms-foundation/package-lock.json', 'package-lock.json'],
  ['cms-foundation/tsconfig.json', 'tsconfig.json'],
  ['cms-content/content-model.mjs', 'content-model.mjs'],
  ['cms-content/content-model-core.mts', 'content-model-core.mts'],
  ['cms-content/editorial-routes.mts', 'editorial-routes.mts'],
  ['cms-identity/native-identity-boundary.mts', 'native-identity-boundary.mts'],
  ['cms-identity/native-access-policy.mts', 'native-access-policy.mts'],
  ['cms-identity/native-mfa-boundary.mts', 'native-mfa-boundary.mts'],
  ['cms-migration/import-proof.config.mjs', 'payload.config.mjs'],
  ['cms-migration/synthetic-import.mjs', 'synthetic-import.mjs'],
  ['cms-migration/synthetic-import-proof.mjs', 'synthetic-import-proof.mjs'],
];
for (const [source, destination] of files) {
  copyFileSync(join(root, 'experiments', source), join(target, destination));
}
console.log('Prepared isolated import proof. No database or dependency operation performed.');
