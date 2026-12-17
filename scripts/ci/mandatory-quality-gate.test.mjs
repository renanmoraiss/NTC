import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateGate } from './mandatory-quality-gate.mjs';

const valid = {
  NTC_LINUX_RESULT: 'success',
  NTC_WINDOWS_RESULT: 'success',
  NTC_CMS_RESULT: 'success',
  NTC_POSTGRES_RESULT: 'success',
  NTC_CMS_HTTP_RESULT: 'success',
  NTC_LINUX_ARTIFACT: '101',
  NTC_WINDOWS_ARTIFACT: '102',
  NTC_PARTNERS_ARTIFACT: '103',
  NTC_POSTGRES_ARTIFACT: '104',
  NTC_ABOUT_ARTIFACT: '105',
  NTC_CMS_PERSISTENCE_ARTIFACT: '106',
  NTC_CMS_HTTP_ARTIFACT: '107',
};

test('gate aceita cinco jobs e sete artefatos distintos', () => {
  const result = evaluateGate(valid);
  assert.equal(result.passed, true);
  assert.equal(result.jobs.length, 5);
  assert.equal(result.artifacts.length, 7);
});

test('qualquer job ausente, cancelado, ignorado ou reprovado bloqueia o gate', () => {
  for (const key of Object.keys(valid).filter((name) => name.endsWith('_RESULT'))) {
    for (const value of ['', undefined, 'failure', 'cancelled', 'skipped', 'neutral']) {
      assert.equal(evaluateGate({ ...valid, [key]: value }).passed, false);
    }
  }
});

test('cada artefato é obrigatório e exige identificador válido', () => {
  for (const key of Object.keys(valid).filter((name) => name.endsWith('_ARTIFACT'))) {
    for (const value of ['', undefined, '0', '-1', 'arbitrary-text']) {
      assert.equal(evaluateGate({ ...valid, [key]: value }).passed, false);
    }
  }
});

test('IDs de artefatos repetidos não satisfazem o gate', () => {
  const result = evaluateGate({ ...valid, NTC_POSTGRES_ARTIFACT: valid.NTC_LINUX_ARTIFACT });
  assert.equal(result.passed, false);
  assert.equal(result.artifacts.filter((item) => !item.passed).length, 2);
});

test('gate não reproduz valores arbitrários do ambiente', () => {
  const result = evaluateGate({ ...valid, NTC_CMS_RESULT: 'sensitive-sentinel' });
  assert.equal(result.passed, false);
  assert.ok(!JSON.stringify(result).includes('sensitive-sentinel'));
});

test('valores não textuais não são convertidos em evidências válidas', () => {
  for (const value of [true, 101, null, [], {}, { toString: () => '101' }]) {
    assert.equal(evaluateGate({ ...valid, NTC_LINUX_ARTIFACT: value }).passed, false);
    assert.equal(evaluateGate({ ...valid, NTC_LINUX_RESULT: value }).passed, false);
  }
});

test('IDs extensos são comparados como texto, sem perda de precisão', () => {
  const environment = {
    ...valid,
    NTC_LINUX_ARTIFACT: '9007199254740992',
    NTC_WINDOWS_ARTIFACT: '9007199254740993',
  };
  assert.equal(evaluateGate(environment).passed, true);
  assert.equal(
    evaluateGate({ ...environment, NTC_WINDOWS_ARTIFACT: environment.NTC_LINUX_ARTIFACT }).passed,
    false,
  );
});
