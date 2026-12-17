import assert from 'node:assert/strict';
import test from 'node:test';
import { APPROVED_ACTIONS, validateWorkflowSecurity } from './github-actions-guard.mjs';

const checkout = 'actions/checkout@' + APPROVED_ACTIONS['actions/checkout'];
const setup = 'actions/setup-node@' + APPROVED_ACTIONS['actions/setup-node'];
const source = [
  'permissions:',
  '  contents: read',
  'jobs:',
  '  quality:',
  '    steps:',
  '      - uses: ' + checkout,
  '        with:',
  '          persist-credentials: false',
  '      - uses: ' + setup,
].join('\n');

test('approved references and read-only permissions retain the original contract', () => {
  assert.deepEqual(validateWorkflowSecurity(source), []);
  assert.deepEqual(validateWorkflowSecurity(source.replaceAll('\n', '\r\n')), []);
});

test('unapproved references and malformed declarations remain rejected', () => {
  for (const ref of ['actions/checkout@main', 'constructor@fixture', '__proto__@fixture', '']) {
    assert.notEqual(validateWorkflowSecurity(source.replace(checkout, ref)).length, 0);
  }
});

test('privileged triggers and token permissions remain rejected', () => {
  for (const change of [
    source.replace('contents: read', 'contents: write'),
    source.replace('permissions:', 'missing:'),
    source + '\n  pull_request_target:',
    source + '\n  workflow_run:',
  ]) {
    assert.notEqual(validateWorkflowSecurity(change).length, 0);
  }
});

test('checkout cannot borrow credential settings from a later step', () => {
  const changed = source.replace('          persist-credentials: false\n', '') +
    '\n        with:\n          persist-credentials: false';
  assert.deepEqual(validateWorkflowSecurity(changed), [
    'Checkout deve desativar persist-credentials.',
  ]);
});
