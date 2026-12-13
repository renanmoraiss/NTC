import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import * as prettier from 'prettier';

const root = resolve(import.meta.dirname, '../..');
const experiments = join(root, 'experiments');
const migrationRoot = join(experiments, 'cms-migration');
const source = join(root, '.local', 'cms-import-provenance-proof');
const target = join(migrationRoot, 'provenance-migrations');
const tested = 'bec78b84d0b9ff76f7351bcef23b87f040a98281';
const baseline = '20261213_021805_content_import';
const incremental = '20261213_063506_import_provenance';
const hashes = {
  [baseline + '.json']: 'ed1018c45d0377538539284dee9528958b39bdc5bd501bdc7e220b6d592a7975',
  [baseline + '.ts']: '2cb950cc23a3724a797e8dd35976fff8eff1388507ff2a452d573b33bd066aa9',
  [incremental + '.json']: '0fefe50cbc872a35cb58410c7173361f57efd56ca7dd9e1b4656f5f8dbb614f9',
  [incremental + '.ts']: 'afa746bf4050c87c4c00ceaf72db527b98b86c48388fbfecdbe2f350e3a02590',
  'index.ts': '8ebd36493a62b10163e460fc3316f3f50f6ba87edd8d05e4631d1e41f9b3600e',
  'provenance-reversibility-proof.sql':
    '5a7ffd0ea1373118b52b44d980173e2e8b8a5ae25a9d8d0e9c11f3b29e99e2ed',
};
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
function git(args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, 'Git verification failed');
  return result.stdout.trim();
}
assert.equal(process.argv.length, 2, 'No arguments accepted');
assert.equal(prettier.version, '3.10.1', 'Pinned Prettier required');
assert.ok(!process.env.CI && !process.env.GITHUB_ACTIONS && !process.env.VERCEL);
assert.equal(
  git(['status', '--porcelain=v1', '--untracked-files=all']),
  '',
  'Clean checkout required',
);
assert.ok(!existsSync(target), 'Preserve existing adoption directory');
for (const directory of [join(root, '.local'), source, join(source, 'import-migrations')]) {
  const stat = lstatSync(directory);
  assert.ok(stat.isDirectory() && !stat.isSymbolicLink(), 'Unsafe local proof directory');
}

const fixtures = [
  ['cms-foundation/package.template.json', 'package.json'],
  ['cms-foundation/package-lock.json', 'package-lock.json'],
  ['cms-foundation/tsconfig.json', 'tsconfig.json'],
  ['cms-content/content-model.mjs', 'content-model.mjs'],
  ['cms-identity/native-identity-boundary.mjs', 'native-identity-boundary.mjs'],
  ['cms-identity/native-mfa-boundary.mjs', 'native-mfa-boundary.mjs'],
  ['cms-migration/import-provenance-proof.config.mjs', 'payload.config.mjs'],
  ['cms-migration/provenance-proof.mjs', 'provenance-proof.mjs'],
  ['cms-migration/institutional-import.mjs', 'institutional-import.mjs'],
  ['cms-migration/payload-contract.mjs', 'payload-contract.mjs'],
  ['cms-migration/identity-plan.mjs', 'identity-plan.mjs'],
  ['cms-migration/import-review.mjs', 'import-review.mjs'],
  ['cms-migration/synthetic-provenance-proof.mjs', 'synthetic-provenance-proof.mjs'],
];
git([
  'diff',
  '--exit-code',
  tested,
  '--',
  ...fixtures.map(([path]) => 'experiments/' + path),
  'experiments/cms-migration/migrations',
]);
const readRegular = (path) => {
  const stat = lstatSync(path);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'Unsafe proof file');
  return readFileSync(path);
};
for (const [path, destination] of fixtures) {
  assert.equal(
    sha(readRegular(join(source, destination))),
    sha(readRegular(join(experiments, path))),
    'Executed fixture differs: ' + destination,
  );
}
const originals = new Map();
for (const [name, hash] of Object.entries(hashes)) {
  const path = name.endsWith('.sql') ? join(source, name) : join(source, 'import-migrations', name);
  const bytes = readRegular(path);
  assert.equal(sha(bytes), hash, 'Reviewed source mismatch: ' + name);
  originals.set(name, bytes);
}
const sqlBlocks = (value) => Array.from(value.matchAll(/\bsql`([\s\S]*?)`/g), (match) => match[1]);
const blocks = sqlBlocks(originals.get(incremental + '.ts').toString('utf8'));
assert.equal(blocks.length, 2);
const proof = originals.get('provenance-reversibility-proof.sql').toString('utf8');
assert.ok(
  blocks.every((block) => proof.includes(block)),
  'SQL proof differs from migration',
);
const artifacts = [];
for (const [name, original] of originals) {
  const filepath = join(target, name);
  let formatted = original;
  if (!name.endsWith('.sql')) {
    const options = await prettier.resolveConfig(filepath, { editorconfig: true });
    formatted = Buffer.from(
      await prettier.format(original.toString('utf8'), { ...options, filepath }),
      'utf8',
    );
    assert.ok(await prettier.check(formatted.toString('utf8'), { ...options, filepath }));
    if (name.endsWith('.json')) {
      assert.deepEqual(
        JSON.parse(formatted.toString('utf8')),
        JSON.parse(original.toString('utf8')),
      );
    } else if (name === 'index.ts') {
      const expected = [baseline, incremental];
      assert.deepEqual(
        [...formatted.toString('utf8').matchAll(/name: '([^']+)'/g)].map((match) => match[1]),
        expected,
      );
      for (const migration of expected)
        assert.ok(formatted.toString('utf8').includes('./' + migration + '.js'));
    } else {
      assert.deepEqual(
        sqlBlocks(formatted.toString('utf8')),
        sqlBlocks(original.toString('utf8')),
        'Migration SQL changed during formatting',
      );
    }
  }
  if (name.startsWith(baseline))
    assert.deepEqual(formatted, readRegular(join(migrationRoot, 'migrations', name)));
  artifacts.push({
    name,
    originalSha256: hashes[name],
    formattedSha256: sha(formatted),
    formatted,
  });
}
const manifest = {
  schemaVersion: 1,
  scope: 'synthetic-provenance-only',
  testedCommit: tested,
  formatter: prettier.version,
  reviewedMigrations: [baseline, incremental],
  originalReviewZipSha256: '71aa774f1c40be2a7dae099bbddc119fc2ff00defc5c3b4349d9aa9c9d359d6b',
  originalUncorrectedMigrationSha256:
    '4e8a558b1e1f35a5efba48c7144d7089feb48cc8a7ed1cd6397395d6bba0e751',
  artifacts: artifacts.map(({ formatted, ...entry }) => entry),
};
const manifestPath = join(target, 'review-manifest.json');
const options = await prettier.resolveConfig(manifestPath, { editorconfig: true });
const manifestText = await prettier.format(JSON.stringify(manifest), {
  ...options,
  filepath: manifestPath,
});

// All checks precede creation. No database connection, overwrite, commit, or push.
mkdirSync(target);
for (const { name, formatted } of artifacts)
  writeFileSync(join(target, name), formatted, { flag: 'wx' });
writeFileSync(manifestPath, manifestText, { flag: 'wx' });
console.log('Reviewed provenance migrations copied; SQL, snapshots and baseline preserved.');
console.log(
  'Review and commit only the seven files in experiments/cms-migration/provenance-migrations.',
);
