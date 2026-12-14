import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const experiments = join(root, 'experiments');
const reviewed = '20261213_021805_content_import';
const tested = '3d0ddc033d6aa4ff0f21866f4482ed11b2f0271b';
const hashes = {
  [reviewed + '.json']: 'ed1018c45d0377538539284dee9528958b39bdc5bd501bdc7e220b6d592a7975',
  [reviewed + '.ts']: '2cb950cc23a3724a797e8dd35976fff8eff1388507ff2a452d573b33bd066aa9',
  'index.ts': '268ac168523e0f293f5847eff08410cb8c0c8a59fec34fcc02cd69aed12b6ab8',
};
const [major, minor, patch] = process.versions.node.split('.').map(Number);
assert.ok(major === 24 && (minor > 22 || (minor === 22 && patch >= 3)), 'Node 24 required');
assert.equal(process.argv.length, 2, 'No arguments accepted');
assert.ok(!process.env.CI && !process.env.GITHUB_ACTIONS && !process.env.VERCEL);
function git(args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, 'Git verification failed');
  return result.stdout.trim();
}
assert.equal(
  git(['status', '--porcelain=v1', '--untracked-files=all']),
  '',
  'Clean checkout required',
);
git([
  'diff',
  '--exit-code',
  tested,
  '--',
  'experiments/cms-content',
  'experiments/cms-identity',
  'experiments/cms-foundation/package-lock.json',
  'experiments/cms-foundation/package.template.json',
]);
const local = join(root, '.local');
if (existsSync(local)) {
  const stat = lstatSync(local);
  assert.ok(stat.isDirectory() && !stat.isSymbolicLink(), 'Unsafe local directory');
}
const target = join(local, 'cms-import-media-proof');
assert.ok(!existsSync(target), 'Media proof directory already exists; preserve it');
const files = [
  ['cms-foundation/package.template.json', 'package.json'],
  ['cms-foundation/package-lock.json', 'package-lock.json'],
  ['cms-foundation/tsconfig.json', 'tsconfig.json'],
  ['cms-content/content-model.mjs', 'content-model.mjs'],
  ['cms-identity/native-identity-boundary.mjs', 'native-identity-boundary.mjs'],
  ['cms-identity/native-mfa-boundary.mjs', 'native-mfa-boundary.mjs'],
  ['cms-migration/import-media-proof.config.mjs', 'payload.config.mjs'],
  ['cms-migration/media-integrity.mjs', 'media-integrity.mjs'],
  ['cms-migration/media-storage-proof.mjs', 'media-storage-proof.mjs'],
  ['cms-migration/synthetic-media-proof.mjs', 'synthetic-media-proof.mjs'],
];
const payloads = files.map(([source, destination]) => ({
  destination,
  bytes: readFileSync(join(experiments, source)),
}));
for (const [name, expected] of Object.entries(hashes)) {
  const bytes = readFileSync(join(experiments, 'cms-migration', 'migrations', name));
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    expected,
    'Migration hash mismatch',
  );
  payloads.push({ destination: join('import-migrations', name), bytes });
}
// All inputs read and checked before creating the new isolated directory.
mkdirSync(local, { recursive: true });
mkdirSync(target);
mkdirSync(join(target, 'import-migrations'));
mkdirSync(join(target, 'proof-objects'));
for (const item of payloads)
  writeFileSync(join(target, item.destination), item.bytes, { flag: 'wx' });
console.log(
  'Prepared isolated media proof with reviewed migrations. No database or install operation.',
);
