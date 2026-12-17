import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessAudit } from './audit-policy.mjs';

function cleanReport() {
  return {
    auditReportVersion: 2,
    metadata: {
      vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 },
    },
    vulnerabilities: {},
  };
}

test('aceita relatório completo sem vulnerabilidades', () => {
  assert.deepEqual(assessAudit(cleanReport()), { safe: true, failures: [] });
});

for (const severity of ['info', 'low', 'moderate', 'high', 'critical']) {
  test('bloqueia vulnerabilidade de severidade ' + severity, () => {
    const report = cleanReport();
    report.metadata.vulnerabilities[severity] = 1;
    report.metadata.vulnerabilities.total = 1;
    report.vulnerabilities.example = { severity };
    assert.equal(assessAudit(report).safe, false);
  });
}

test('bloqueia o antigo advisory de picomatch sem exceção', () => {
  const report = cleanReport();
  report.metadata.vulnerabilities.high = 1;
  report.metadata.vulnerabilities.total = 1;
  report.vulnerabilities.picomatch = {
    severity: 'high',
    via: [{ url: 'https://github.com/advisories/GHSA-fc5q-39xc-vjpf' }],
  };
  assert.equal(assessAudit(report).safe, false);
});

test('bloqueia erro de registry mesmo com contagens zeradas', () => {
  assert.equal(assessAudit({ ...cleanReport(), error: { code: 'EAI_AGAIN' } }).safe, false);
});

test('bloqueia relatório ausente, inválido ou com versão desconhecida', () => {
  for (const report of [null, {}, [], { ...cleanReport(), auditReportVersion: 3 }]) {
    assert.equal(assessAudit(report).safe, false);
  }
});

test('bloqueia mapa de vulnerabilidades inválido', () => {
  for (const vulnerabilities of [null, [], undefined]) {
    assert.equal(assessAudit({ ...cleanReport(), vulnerabilities }).safe, false);
  }
});

test('bloqueia contagens ausentes, negativas ou não inteiras', () => {
  for (const value of [undefined, -1, 0.5, '0']) {
    const report = cleanReport();
    report.metadata.vulnerabilities.low = value;
    assert.equal(assessAudit(report).safe, false);
  }
});

test('bloqueia total incompatível com contagens detalhadas', () => {
  const report = cleanReport();
  report.metadata.vulnerabilities.high = 1;
  assert.equal(assessAudit(report).safe, false);
});

test('bloqueia contagens positivas sem registros detalhados', () => {
  const report = cleanReport();
  report.metadata.vulnerabilities.high = 1;
  report.metadata.vulnerabilities.total = 1;
  assert.equal(assessAudit(report).safe, false);
});

test('bloqueia registros detalhados mesmo com contagens zeradas', () => {
  const report = cleanReport();
  report.vulnerabilities.example = { severity: 'high' };
  assert.equal(assessAudit(report).safe, false);
});

test('bloqueia metadados ausentes ou inválidos', () => {
  for (const metadata of [undefined, null, {}, { vulnerabilities: [] }]) {
    assert.equal(assessAudit({ ...cleanReport(), metadata }).safe, false);
  }
});

test('contagens de tipos inválidos são rejeitadas sem coerção', () => {
  for (const value of [NaN, Infinity, true, null, {}, [], Symbol('fixture'), 0n]) {
    const report = cleanReport();
    report.metadata.vulnerabilities.total = value;
    assert.equal(assessAudit(report).safe, false);
    report.metadata.vulnerabilities.total = 0;
    report.metadata.vulnerabilities.info = value;
    assert.equal(assessAudit(report).safe, false);
  }
});
