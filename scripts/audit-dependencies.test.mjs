import assert from 'node:assert/strict';
import test from 'node:test';
import { runDependencyAudits } from './audit-dependencies.mts';

const context = { root: '/fixture', npmCli: undefined, execPath: '/node', platform: 'linux' };
const clean = {
  auditReportVersion: 2,
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } },
  vulnerabilities: {},
};
const result = (report = clean, status = 0) => ({ status, stdout: JSON.stringify(report), stderr: '' });

function fixture(...results) {
  const calls = [];
  const execute = (command, args, options) => {
    calls.push({ command, args, options });
    assert.ok(results.length, 'unexpected audit');
    return results.shift();
  };
  return { calls, execute };
}

test('production and full audits run in order with the original process limits', () => {
  const f = fixture(result(), result());
  runDependencyAudits(context, f.execute);
  assert.deepEqual(f.calls.map(({ command, args }) => [command, args]), [
    ['npm', ['audit', '--json', '--audit-level=info', '--omit=dev']],
    ['npm', ['audit', '--json', '--audit-level=info']],
  ]);
  for (const { options } of f.calls) {
    assert.deepEqual(options, {
      cwd: '/fixture',
      encoding: 'utf8',
      maxBuffer: 12 * 1024 * 1024,
      timeout: 120000,
      shell: false,
    });
  }
});

test('Windows and npm CLI bindings preserve executable and shell selection', () => {
  const windows = fixture(result(), result());
  runDependencyAudits({ ...context, platform: 'win32' }, windows.execute);
  assert.ok(windows.calls.every(({ command, options }) => command === 'npm.cmd' && options.shell));
  const npm = fixture(result(), result());
  runDependencyAudits({ ...context, platform: 'win32', npmCli: 'npm-cli.js' }, npm.execute);
  assert.ok(
    npm.calls.every(
      ({ command, args, options }) =>
        command === '/node' && args[0] === 'npm-cli.js' && options.shell === false,
    ),
  );
});

test('nonzero status or a vulnerability blocks production before full audit', () => {
  const finding = {
    ...clean,
    vulnerabilities: { fixture: { severity: 'info' } },
    metadata: { vulnerabilities: { ...clean.metadata.vulnerabilities, info: 1, total: 1 } },
  };
  for (const response of [result(clean, 1), result(finding)]) {
    const f = fixture(response);
    assert.throws(
      () => runDependencyAudits(context, f.execute),
      /AUDITORIA DE PRODUÇÃO BLOQUEADA/,
    );
    assert.equal(f.calls.length, 1);
  }
  const f = fixture(result(), result(finding));
  assert.throws(() => runDependencyAudits(context, f.execute), /AUDITORIA COMPLETA BLOQUEADA/);
  assert.equal(f.calls.length, 2);
});

test('spawn failure, malformed JSON and registry errors fail closed', () => {
  for (const [response, message] of [
    [{ ...result(), status: null, error: new Error('fixture timeout') }, /não pôde concluir/],
    [result(clean, 2), /não pôde concluir/],
    [{ ...result(), stdout: 'invalid JSON' }, /resposta não JSON/],
    [result({ error: { code: 'fixture registry' } }), /Erro do registry/],
  ]) {
    const f = fixture(response);
    assert.throws(() => runDependencyAudits(context, f.execute), message);
    assert.equal(f.calls.length, 1);
  }
});

test('JSON values outside the report schema cannot pass even with status zero', () => {
  for (const report of [null, true, 0, [], {}, 'fixture']) {
    const f = fixture(result(report));
    assert.throws(
      () => runDependencyAudits(context, f.execute),
      /Relatório npm audit ausente ou inválido/,
    );
    assert.equal(f.calls.length, 1);
  }
});
