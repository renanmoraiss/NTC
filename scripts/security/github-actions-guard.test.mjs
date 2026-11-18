import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateWorkflowSecurity } from './github-actions-guard.mjs';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');

test('aceita somente actions revisadas, token de leitura e checkout sem credenciais', () => {
  assert.deepEqual(validateWorkflowSecurity(workflow), []);
});

test('não executa CI duplicado em pushes de branches com PR aberto', () => {
  assert.match(workflow, /^  push:\n    branches: \[main\]$/m);
  assert.match(workflow, /^  pull_request:$/m);
});

test('bloqueia referência mutável como tag v7', () => {
  const changed = workflow.replace(
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/checkout@v7',
  );
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('bloqueia action desconhecida mesmo com SHA completo', () => {
  const changed = workflow.replace(
    'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
    'unknown/action@949feb2413d6458794dcd2491c4babbbce0c15c1',
  );
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('bloqueia token com permissão de escrita', () => {
  const changed = workflow.replace('  contents: read', '  contents: write');
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('bloqueia checkout que persiste credenciais', () => {
  const changed = workflow.replaceAll('          persist-credentials: false\n', '');
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});

test('bloqueia triggers privilegiados', () => {
  const changed = workflow.replace(
    '  pull_request:\n',
    '  pull_request:\n  pull_request_target:\n',
  );
  assert.notDeepEqual(validateWorkflowSecurity(changed), []);
});
