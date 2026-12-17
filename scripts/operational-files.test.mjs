import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { scanSecrets } from './check-secrets.mts';
import { clearStaleNextDevTypes } from './clear-stale-next-dev-types.mts';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ntc-files-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return {
    root,
    write(name, content = '') {
      const path = join(root, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    },
  };
}

// Synthetic markers are assembled at runtime so the scanner does not flag this test source.
const markers = [
  ['private-key', '-----BEGIN ' + 'PRIVATE KEY-----'],
  ['github-token', 'gh' + 'p_' + 'a'.repeat(36)],
  ['aws-access-key', 'AK' + 'IA' + 'A'.repeat(16)],
  ['openai-key', 's' + 'k-' + 'a'.repeat(48)],
];

test('exported tree reports only paths and categories, not matching values', (t) => {
  const f = fixture(t);
  f.write('.env', 'synthetic fixture');
  f.write('.env.example', 'safe');
  for (const [name, value] of markers) f.write(name + '.txt', value);
  const result = scanSecrets(f.root);
  assert.equal(result.fileCount, 6);
  assert.deepEqual(result.findings.sort(), [
    '.env: forbidden-secret-file',
    ...markers.map(([name]) => name + '.txt: ' + name),
  ].sort());
  for (const [, value] of markers) assert.ok(!JSON.stringify(result).includes(value));
});

test('exported tree preserves existing directory, binary and size exclusions', (t) => {
  const f = fixture(t);
  const marker = markers[0][1];
  for (const name of ['node_modules', '.next', 'dist', 'build', 'playwright-report', 'test-results']) {
    f.write(name + '/fixture.txt', marker);
  }
  f.write('.codex/fixture.txt', marker);
  f.write('fixture.png', marker);
  f.write('large.txt', marker + 'x'.repeat(2_000_000));
  f.write('safe.txt', 'ordinary content');
  assert.deepEqual(scanSecrets(f.root), { fileCount: 4, findings: [] });
});

test('Git mode includes tracked and untracked files but honors ignore rules', (t) => {
  const f = fixture(t);
  execFileSync('git', ['init', '-q', f.root]);
  f.write('.gitignore', 'ignored.txt\n');
  f.write('tracked.txt', markers[1][1]);
  execFileSync('git', ['-C', f.root, 'add', 'tracked.txt', '.gitignore']);
  f.write('untracked.txt', markers[2][1]);
  f.write('ignored.txt', markers[3][1]);
  const result = scanSecrets(f.root);
  assert.equal(result.fileCount, 3);
  assert.deepEqual(result.findings.sort(), ['tracked.txt: github-token', 'untracked.txt: aws-access-key']);
});

test('Next cleanup removes only development types and is idempotent', (t) => {
  const f = fixture(t);
  f.write('web/.next/dev/types/validator.ts');
  f.write('web/.next/types/validator.ts');
  f.write('web/.next/dev/cache/fixture');
  f.write('web/src/app/page.tsx');
  clearStaleNextDevTypes(f.root);
  clearStaleNextDevTypes(f.root);
  assert.equal(existsSync(join(f.root, 'web/.next/dev/types')), false);
  for (const path of ['web/.next/types/validator.ts', 'web/.next/dev/cache/fixture', 'web/src/app/page.tsx']) {
    assert.equal(existsSync(join(f.root, path)), true);
  }
});
