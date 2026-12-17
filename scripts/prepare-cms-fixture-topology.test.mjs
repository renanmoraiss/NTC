import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Use the existing pinned workspace compiler for syntax, not a regular expression over comments.
const ts = createRequire(new URL('../web/package.json', import.meta.url))('typescript');
const root = fileURLToPath(new URL('../', import.meta.url));
const suffixes = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'];
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() === true;
const display = (root, path) => relative(root, path).split(sep).join('/');

function moduleSpecifiers(path) {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = new Set();
  function add(node) {
    if (node && ts.isStringLiteralLike(node) && /^(?:\.\.?)\//.test(node.text)) names.add(node.text);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) add(node.moduleReference.expression);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return names;
}

function localModuleAvailable(root, importer, name) {
  const path = resolve(dirname(importer), name);
  const within = relative(root, path);
  if (isAbsolute(within) || within === '..' || within.startsWith('..' + sep)) return false;
  const candidates = extname(path) ? [path] : [path, ...suffixes.flatMap((ext) => [path + ext, join(path, 'index' + ext)])];
  return candidates.some(isFile);
}

function inspectFixture(root) {
  const missing = [];
  let modules = 0;
  let edges = 0;
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name)) {
        modules++;
        for (const name of moduleSpecifiers(path)) {
          edges++;
          if (!localModuleAvailable(root, path, name)) missing.push(display(root, path) + ' -> ' + name);
        }
      }
    }
  }
  walk(root);
  return { modules, edges, missing: missing.sort() };
}

function withScratch(work) {
  const scratch = mkdtempSync(join(tmpdir(), 'ntc-cms-topology-'));
  try { return work(scratch); }
  finally { rmSync(scratch, { recursive: true, force: true }); }
}

test('topology checker catches missing literal imports, reexports, types and dynamic imports', () => withScratch((scratch) => {
  const fixture = join(scratch, 'fixture');
  mkdirSync(join(fixture, 'nested'), { recursive: true });
  writeFileSync(join(scratch, 'outside.mts'), 'export {};');
  writeFileSync(join(fixture, 'present.mts'), 'export const value = 1;');
  writeFileSync(join(fixture, 'nested', 'index.ts'), 'export type Present = number;');
  writeFileSync(join(fixture, 'entry.mts'), [
    "import { value } from './present.mts';",
    "import type { Present } from './nested';",
    "import './missing.mts';",
    "export { value as absent } from './absent.mts';",
    "type T = import('./type.mts').Missing;",
    "const later = () => import('./dynamic.mjs');",
    "import '../outside.mts';",
    "// import './comment.mts';",
    "const sample = \"import './example.mts'\";",
    "import { getPayload } from 'payload';",
  ].join('\n'));
  assert.deepEqual(inspectFixture(fixture), {
    modules: 3, edges: 7,
    missing: [
      'entry.mts -> ../outside.mts',
      'entry.mts -> ./absent.mts',
      'entry.mts -> ./dynamic.mjs',
      'entry.mts -> ./missing.mts',
      'entry.mts -> ./type.mts',
    ],
  });
}));

test('active CMS preparers produce closed local module graphs in an isolated checkout', () => withScratch((scratch) => {
  const copy = (name) => {
    const destination = join(scratch, name);
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(join(root, name), destination, {
      recursive: true,
      filter: (source) => !/(?:^|[\\/])(?:node_modules|\.next|\.local|\.git|\.env(?:\.[^\\/]+)?)(?:[\\/]|$)/.test(source) || source.endsWith('.env.example'),
    });
  };
  for (const directory of ['cms-foundation', 'cms-identity', 'cms-content', 'cms-admin', 'cms-native-next', 'cms-migration']) copy('experiments/' + directory);
  for (const file of ['scripts/prepare-cms-foundation.mjs', 'scripts/prepare-cms-foundation.mts', 'scripts/prepare-cms-admin.mjs', 'scripts/prepare-cms-admin.mts', 'scripts/ci/cms-native-navigation-browser.mjs', 'scripts/ci/cms-native-navigation-browser.mts', 'scripts/ci/cms-native-navigation-transport.mts', 'scripts/ci/cms-native-navigation-actions.mts', 'scripts/ci/cms-native-navigation-rights.mts', 'scripts/ci/cms-native-navigation-recovery.mts', 'scripts/ci/cms-native-navigation-upload.mts', 'scripts/ci/cms-native-navigation-access.mts', 'scripts/ci/cms-native-navigation-editor.mts', 'scripts/ci/cms-native-navigation-revisions.mts', 'scripts/ci/cms-native-navigation-review.mts', 'scripts/ci/cms-native-navigation-publication.mts', 'scripts/ci/cms-native-navigation-history.mts', 'web/public/images/ntc-logo.png']) copy(file);
  for (const name of ['cms-foundation', 'cms-admin']) {
    const run = spawnSync(process.execPath, [join(scratch, 'scripts', 'prepare-' + name + '.mjs')], { cwd: scratch, encoding: 'utf8', windowsHide: true });
    assert.ifError(run.error);
    assert.equal(run.status, 0, name + ': ' + run.stderr);
    const target = join(scratch, '.local', name);
    const graph = inspectFixture(target);
    assert.ok(graph.modules > 0 && graph.edges > 0, name + ': empty graph');
    assert.deepEqual(graph.missing, [], name + ': unresolved relative module paths');
    const manifestText = readFileSync(join(target, 'package.json'), 'utf8');
    const repeat = spawnSync(process.execPath, [join(scratch, 'scripts', 'prepare-' + name + '.mjs')], { cwd: scratch, encoding: 'utf8', windowsHide: true });
    assert.ifError(repeat.error);
    assert.notEqual(repeat.status, 0, name + ': existing fixture must not be overwritten');
    assert.equal(readFileSync(join(target, 'package.json'), 'utf8'), manifestText);
    const manifest = JSON.parse(manifestText);
    for (const path of manifest.scripts.test.split(/\s+/).filter((part) => part.endsWith('.test.mjs'))) assert.ok(isFile(join(target, path)), name + ': ' + path);
    if (name === 'cms-foundation') {
      const config = JSON.parse(readFileSync(join(target, 'tsconfig.payload-contracts.json'), 'utf8'));
      for (const path of config.files) assert.ok(isFile(join(target, path)), name + ': ' + path);
    }
  }
}));
