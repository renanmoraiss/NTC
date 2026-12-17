import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runFormatCheck } from './check-format.mts';

function fixture(t, status = 1) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'ntc-format-runner-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = join(directory, 'repo');
  mkdirSync(root);
  writeFileSync(join(root, 'file.ts'), 'synthetic-secret\n');
  writeFileSync(join(directory, 'outside.ts'), 'outside-sentinel\n');
  const calls = [];
  const messages = [];
  const codes = [];
  const ports = {
    check() {
      calls.push('check');
      return { status };
    },
    list() {
      calls.push('list');
      return { status: 1, stdout: 'file.ts\n' };
    },
    async loadFormatter() {
      calls.push('load');
      return {
        async resolveConfig(file, options) {
          assert.equal(file, join(root, 'file.ts'));
          assert.deepEqual(options, { editorconfig: true });
          return { singleQuote: true };
        },
        async format(source, options) {
          calls.push('format');
          assert.equal(source, 'synthetic-secret\n');
          assert.deepEqual(options, { singleQuote: true, filepath: join(root, 'file.ts') });
          return 'formatted\n';
        },
      };
    },
    setExitCode: (code) => codes.push(code),
    log: (message) => messages.push(message),
  };
  return { root, ports, calls, codes, messages };
}

test('successful or failed execution without differences never loads the formatter', async (t) => {
  for (const [status, code] of [
    [0, 0],
    [2, 2],
    [null, 1],
  ]) {
    const f = fixture(t, status);
    await runFormatCheck(f.root, f.ports);
    assert.deepEqual(f.calls, ['check']);
    assert.deepEqual(f.codes, [code]);
    assert.deepEqual(f.messages, []);
  }
});

test('format failure preserves exit status and logs only paths and diff intervals', async (t) => {
  const f = fixture(t);
  await runFormatCheck(f.root, f.ports);
  assert.deepEqual(f.calls, ['check', 'load', 'list', 'format']);
  assert.deepEqual(f.codes, [1]);
  assert.deepEqual(f.messages, ['Formatação: "file.ts"', '@@ -1 +1 @@']);
});

test('external path is never passed to the formatter', async (t) => {
  const f = fixture(t);
  f.ports.list = () => ({ status: 1, stdout: '../outside.ts\n' });
  await runFormatCheck(f.root, f.ports);
  assert.deepEqual(f.calls, ['check', 'load']);
  assert.deepEqual(f.codes, [1]);
  assert.deepEqual(f.messages, [
    'Diagnóstico adicional indisponível; reprovação do Prettier preservada.',
  ]);
});

test('formatter and listing errors preserve failure and omit error contents', async (t) => {
  const f = fixture(t);
  f.ports.loadFormatter = async () => {
    throw new Error('sensitive-sentinel');
  };
  await runFormatCheck(f.root, f.ports);
  assert.deepEqual(f.codes, [1]);
  assert.deepEqual(f.messages, [
    'Diagnóstico adicional indisponível; reprovação do Prettier preservada.',
  ]);
  const g = fixture(t);
  g.ports.list = () => ({ status: 2, stdout: 'sensitive-sentinel' });
  await runFormatCheck(g.root, g.ports);
  assert.deepEqual(g.codes, [1]);
  assert.deepEqual(g.messages, f.messages);
});
