import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const foundation = join(root, 'experiments', 'cms-foundation');
const source = join(root, 'experiments', 'cms-admin');
const target = join(root, '.local', 'cms-admin');
const [major, minor, patch] = process.versions.node.split('.').map(Number);

if (
  major !== 24 ||
  minor === undefined ||
  patch === undefined ||
  !Number.isInteger(minor) ||
  !Number.isInteger(patch) ||
  minor < 22 ||
  (minor === 22 && patch < 3)
) {
  throw new Error('O painel experimental exige Node 24.22.3 ou posterior da linha 24.');
}
if (existsSync(target)) {
  throw new Error('O diretório administrativo local já existe; preserve-o antes de recriar.');
}

const template: unknown = JSON.parse(readFileSync(join(foundation, 'package.template.json'), 'utf8'));
if (typeof template !== 'object' || template === null || Array.isArray(template)) {
  throw new Error('Manifesto administrativo inválido.');
}
const scripts = {
  test: 'node --test environment.test.mjs',
  migrate: 'node --env-file=.env payload-cli.mjs migrate',
  'migrate:status': 'node --env-file=.env payload-cli.mjs migrate:status',
  'generate:importmap': 'node --env-file=.env payload-cli.mjs generate:importmap',
  'generate:types': 'node --env-file=.env payload-cli.mjs generate:types',
  dev: 'node --env-file=.env start-admin.mjs',
};

const manifest = { ...template, scripts };

mkdirSync(target, { recursive: true });
for (const name of [
  'environment.mts',
  'environment.test.mjs',
  'payload.config.js',
  'next.config.mjs',
  'tsconfig.json',
  'proxy.ts',
  'start-admin.mjs',
  'payload-cli.mjs',
  'http-smoke.mjs',
  'ci-seed.mjs',
  'ci-auth-smoke.mjs',
  'cookie-attributes.mts',
  '.env.example',
]) {
  copyFileSync(join(source, name), join(target, name));
}
cpSync(join(source, 'app'), join(target, 'app'), { recursive: true });
const branding = join(target, 'public', 'ntc-brand');
mkdirSync(branding, { recursive: true });
copyFileSync(join(root, 'web', 'public', 'images', 'ntc-logo.png'), join(branding, 'ntc-logo.png'));
cpSync(join(foundation, 'migrations'), join(target, 'migrations'), { recursive: true });
copyFileSync(join(foundation, 'package-lock.json'), join(target, 'package-lock.json'));
writeFileSync(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Painel preparado em .local/cms-admin. Nenhuma dependência instalada.');
