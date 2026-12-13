import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import * as prettier from 'prettier';

const root = resolve(import.meta.dirname, '../..');
const source = join(root, '.local', 'cms-import-proof', 'import-migrations');
const target = join(root, 'experiments', 'cms-migration', 'migrations');
const reviewed = '20261213_021805_content_import';
const hashes = {
  [reviewed + '.json']: '3c0604bfbcd0a3d1a4aa7c199b2ad44012e2b9f202c8176696b9d08669d4f411',
  [reviewed + '.ts']: '7abcd66128f9b07b6ba92e70f08b2021fcb812468d9366bf3eff276424e5d9b7',
  'index.ts': '3731733d5b44607f6c09c389307899523104a5db28474a750fb1c4dd64977b84',
};
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const git = (args) => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, 'Git verification failed');
  return result.stdout.trim();
};

assert.equal(process.argv.length, 2, 'No arguments accepted');
assert.equal(prettier.version, '3.10.1', 'Pinned Prettier required');
assert.equal(
  git(['status', '--porcelain=v1', '--untracked-files=all']),
  '',
  'Clean checkout required',
);
git([
  'diff',
  '--exit-code',
  '3d0ddc033d6aa4ff0f21866f4482ed11b2f0271b',
  '--',
  'experiments/cms-content',
  'experiments/cms-identity',
  'experiments/cms-foundation/package-lock.json',
  'experiments/cms-foundation/package.template.json',
]);
const sqlBlocks = (value) => Array.from(value.matchAll(/\bsql`([\s\S]*?)`/g), (match) => match[1]);
const artifacts = [];
for (const [name, digest] of Object.entries(hashes)) {
  const original = readFileSync(join(source, name));
  assert.equal(sha(original), digest, 'Reviewed source mismatch: ' + name);
  const filepath = join(target, name);
  const options = await prettier.resolveConfig(filepath, { editorconfig: true });
  const formatted = await prettier.format(original.toString('utf8'), { ...options, filepath });
  assert.ok(await prettier.check(formatted, { ...options, filepath }));
  if (name.endsWith('.json')) {
    assert.deepEqual(JSON.parse(formatted), JSON.parse(original.toString('utf8')));
  } else if (name === reviewed + '.ts') {
    const blocks = sqlBlocks(original.toString('utf8'));
    assert.equal(blocks.length, 2);
    assert.deepEqual(sqlBlocks(formatted), blocks, 'Generated SQL changed during formatting');
  } else {
    assert.ok(formatted.includes('./' + reviewed + '.js'));
    assert.ok(formatted.includes("name: '" + reviewed + "'"));
  }
  artifacts.push({ name, originalSha256: digest, formattedSha256: sha(formatted), formatted });
}
const manifest = {
  schemaVersion: 1,
  reviewedMigration: reviewed,
  testedCommit: '3d0ddc033d6aa4ff0f21866f4482ed11b2f0271b',
  formatter: prettier.version,
  artifacts: artifacts.map(({ formatted, ...entry }) => entry),
};
const manifestPath = join(target, 'review-manifest.json');
const manifestOptions = await prettier.resolveConfig(manifestPath, { editorconfig: true });
const manifestText = await prettier.format(JSON.stringify(manifest), {
  ...manifestOptions,
  filepath: manifestPath,
});

// No database operation, no overwrite, no commit or push.
mkdirSync(target);
for (const artifact of artifacts) {
  writeFileSync(join(target, artifact.name), artifact.formatted, { flag: 'wx' });
}
writeFileSync(manifestPath, manifestText, { flag: 'wx' });
console.log('Reviewed migration copied; SQL and snapshot preserved.');
console.log('Review and commit only the four files in experiments/cms-migration/migrations.');
