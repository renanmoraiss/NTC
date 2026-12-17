import assert from 'node:assert/strict';
import test from 'node:test';
import { checkExitCode, diffLocations } from './format-diagnostics.mjs';

test('formatação idêntica não produz divergências', () => {
  assert.deepEqual(diffLocations('same\n', 'same\n'), []);
});

test('diagnóstico informa todos os intervalos sem reproduzir conteúdo', () => {
  const before = 'synthetic-secret\n2\n3\n4\n5\n6\n7\n8\n9\nold\n';
  const after = 'formatted\n2\n3\n4\n5\n6\n7\n8\n9\nnew\n';
  assert.deepEqual(diffLocations(before, after), ['@@ -1 +1 @@', '@@ -10 +10 @@']);
});

test('diagnóstico preserva reprovação, erro de execução e sinais', () => {
  assert.equal(checkExitCode({ status: 0 }), 0);
  assert.equal(checkExitCode({ status: 1 }), 1);
  assert.equal(checkExitCode({ status: 2 }), 2);
  assert.equal(checkExitCode({ status: null, signal: 'SIGTERM' }), 1);
  assert.equal(checkExitCode({ error: new Error('spawn') }), 1);
});

test('status malformado não transforma falha em sucesso', () => {
  for (const status of ['0', false, null, undefined, NaN, Infinity, 0.5, {}]) {
    assert.equal(checkExitCode({ status }), 1);
  }
});

test('inserções e remoções retornam apenas intervalos numéricos', () => {
  assert.deepEqual(diffLocations('', 'synthetic-secret\n'), ['@@ -0,0 +1 @@']);
  assert.deepEqual(diffLocations('synthetic-secret\n', ''), ['@@ -1 +0,0 @@']);
});
