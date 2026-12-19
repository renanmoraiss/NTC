import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const foundation = join(root, 'experiments', 'cms-foundation');
const source = join(root, 'experiments', 'cms-admin');
const target = join(root, '.local', 'cms-admin');
const [major, minor, patch] = process.versions.node.split('.').map(Number);

if (major !== 24 || minor < 22 || (minor === 22 && patch < 3)) {
  throw new Error('O painel experimental exige Node 24.22.3 ou posterior da linha 24.');
}
if (existsSync(target)) {
  throw new Error('O diretório administrativo local já existe; preserve-o antes de recriar.');
}

const manifest = JSON.parse(readFileSync(join(foundation, 'package.template.json'), 'utf8'));
manifest.scripts = {
  test: 'node --test environment.test.mjs',
  migrate: 'node --env-file=.env payload-cli.mts migrate',
  'migrate:status': 'node --env-file=.env payload-cli.mts migrate:status',
  'generate:importmap': 'node --env-file=.env payload-cli.mts generate:importmap',
  'generate:types': 'node --env-file=.env payload-cli.mts generate:types',
  dev: 'node --env-file=.env start-admin.mts',
};

mkdirSync(target, { recursive: true });
for (const name of [
  'environment.mts',
  'environment.test.mjs',
  'payload.config.ts',
  'next.config.mts',
  'jsconfig.json',
  'tsconfig.contracts.json',
  'proxy.ts',
  'start-admin.mts',
  'payload-cli.mts',
  'http-smoke.mjs',
  'ci-seed.mjs',
  'ci-auth-smoke.mjs',
  'cookie-attributes.mjs',
  '.env.example',
]) {
  copyFileSync(join(source, name), join(target, name));
}
cpSync(join(source, 'app'), join(target, 'app'), { recursive: true });
cpSync(join(source, 'branding'), join(target, 'branding'), { recursive: true });
const branding = join(target, 'public', 'ntc-brand');
mkdirSync(branding, { recursive: true });
copyFileSync(join(root, 'web', 'public', 'images', 'ntc-logo.png'), join(branding, 'ntc-logo.png'));
cpSync(join(foundation, 'migrations'), join(target, 'migrations'), { recursive: true });
copyFileSync(join(foundation, 'package-lock.json'), join(target, 'package-lock.json'));
writeFileSync(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Painel preparado em .local/cms-admin. Nenhuma dependência instalada.');
