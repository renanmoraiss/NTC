import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POLICY, assessFullAudit, assessProductionAudit } from './picomatch-risk-policy.mjs';

const NOW = new Date('2026-11-18T12:00:00Z');

function report() {
  return {
    auditReportVersion: 2,
    metadata: {
      vulnerabilities: { info: 0, low: 0, moderate: 0, high: 2, critical: 0, total: 2 },
    },
    vulnerabilities: {
      picomatch: {
        name: 'picomatch',
        severity: 'high',
        via: [
          {
            name: 'picomatch',
            severity: 'high',
            url: POLICY.advisoryUrl,
            title: 'ReDoS in single-branch extglobs',
          },
        ],
        nodes: ['node_modules/vite/node_modules/picomatch'],
      },
      vite: {
        name: 'vite',
        severity: 'high',
        via: ['picomatch'],
        nodes: ['node_modules/vite'],
      },
    },
  };
}

function lockfile() {
  return {
    packages: {
      'node_modules/vite/node_modules/picomatch': { version: '4.0.7', dev: true },
      'node_modules/vite': { version: '8.3.8', dev: true },
    },
  };
}

test('permite exclusivamente o aviso conhecido e propagado no grafo dev', () => {
  const check = assessFullAudit(report(), lockfile(), NOW);
  assert.deepEqual(check, { accepted: true, clean: false, failures: [] });
});

test('auditoria limpa passa independentemente de exceção', () => {
  const clean = report();
  clean.vulnerabilities = {};
  clean.metadata.vulnerabilities.high = 0;
  clean.metadata.vulnerabilities.total = 0;
  assert.deepEqual(assessFullAudit(clean, lockfile(), NOW), {
    accepted: true,
    clean: true,
    failures: [],
  });
  assert.deepEqual(assessProductionAudit(clean), { safe: true, failures: [] });
});

test('bloqueia risco novo com outro advisory no mesmo pacote', () => {
  const affected = report();
  affected.vulnerabilities.picomatch.via.push({
    name: 'picomatch',
    severity: 'high',
    url: 'https://github.com/advisories/GHSA-diferente',
  });
  assert.equal(assessFullAudit(affected, lockfile(), NOW).accepted, false);
});

test('bloqueia novo pacote e nova rota de vulnerabilidade', () => {
  const affected = report();
  affected.vulnerabilities.other = {
    name: 'other',
    severity: 'high',
    via: ['vite'],
    nodes: ['node_modules/other'],
  };
  affected.metadata.vulnerabilities.high = 3;
  affected.metadata.vulnerabilities.total = 3;
  assert.equal(assessFullAudit(affected, lockfile(), NOW).accepted, false);
});

test('bloqueia pacote vulnerável que alcance dependências de produção', () => {
  const lock = lockfile();
  lock.packages['node_modules/vite'].dev = false;
  assert.equal(assessFullAudit(report(), lock, NOW).accepted, false);
});

test('bloqueia versão inédita sem avaliação prévia', () => {
  const lock = lockfile();
  lock.packages['node_modules/vite/node_modules/picomatch'].version = '4.0.8';
  assert.equal(assessFullAudit(report(), lock, NOW).accepted, false);
});

test('bloqueia após o prazo de revisão sem renovação implícita', () => {
  assert.equal(
    assessFullAudit(report(), lockfile(), new Date('2026-12-17T00:00:00Z')).accepted,
    false,
  );
});

test('bloqueia relatório incompleto ou diferente do schema oficial', () => {
  assert.equal(assessFullAudit({ error: 'registry offline' }, lockfile(), NOW).accepted, false);
  assert.equal(assessProductionAudit({}).safe, false);
});

test('bloqueia metadados incompatíveis e cadeias que não apontam para picomatch', () => {
  const affected = report();
  affected.metadata.vulnerabilities.total = 1;
  affected.vulnerabilities.vite.via = ['unknown'];
  assert.equal(assessFullAudit(affected, lockfile(), NOW).accepted, false);
});

test('rejeita qualquer vulnerabilidade em produção mesmo que a de desenvolvimento seja aceita', () => {
  assert.equal(assessProductionAudit(report()).safe, false);
});

test('bloqueia relatórios com contagens inconsistentes mesmo quando não há itens detalhados', () => {
  const clean = report();
  clean.vulnerabilities = {};
  clean.metadata.vulnerabilities.high = 1;
  clean.metadata.vulnerabilities.total = 0;
  assert.equal(assessFullAudit(clean, lockfile(), NOW).accepted, false);
  assert.equal(assessProductionAudit(clean).safe, false);
});

test('bloqueia troca das severidades sem alteração do total geral', () => {
  const affected = report();
  affected.metadata.vulnerabilities.high = 1;
  affected.metadata.vulnerabilities.moderate = 1;
  assert.equal(assessFullAudit(affected, lockfile(), NOW).accepted, false);
});

test('bloqueia mudança da versão de uma dependência transitiva autorizada', () => {
  const lock = lockfile();
  lock.packages['node_modules/vite'].version = '8.3.9';
  assert.equal(assessFullAudit(report(), lock, NOW).accepted, false);
});

test('bloqueia novo caminho de instalação mesmo para pacote e versão dev conhecidos', () => {
  const affected = report();
  affected.vulnerabilities.vite.nodes = ['node_modules/custom/node_modules/vite'];
  const lock = lockfile();
  lock.packages['node_modules/custom/node_modules/vite'] = { version: '8.3.8', dev: true };
  assert.equal(assessFullAudit(affected, lock, NOW).accepted, false);
});

test('bloqueia campos de severidade ausentes na auditoria', () => {
  const affected = report();
  delete affected.metadata.vulnerabilities.critical;
  assert.equal(assessFullAudit(affected, lockfile(), NOW).accepted, false);
});
