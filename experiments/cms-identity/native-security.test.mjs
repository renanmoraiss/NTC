import assert from 'node:assert/strict';
import { createSecretKey, randomBytes } from 'node:crypto';
import test from 'node:test';
import { accountScope } from './native-admission.mjs';
import { auditSecurity, insertSecurityEvent, securityEvent } from './native-security-events.mts';

test('evento tem somente campos fechados e identificadores internos', () => {
  const event = securityEvent('recover', 'accepted', 1, 2);
  assert.equal(event.length, 5);
  assert.match(event[0], /^[0-9a-f-]{36}$/);
  assert.deepEqual(event.slice(1), ['recover', 'accepted', 1, 2]);
  assert.deepEqual(securityEvent('http.denial', 'denied').slice(1), [
    'http.denial',
    'denied',
    null,
    null,
  ]);
});

test('evento recusa ação, resultado e identificadores fora do contrato', () => {
  for (const args of [
    ['arbitrary', 'accepted'],
    ['login', 'arbitrary'],
    ['login', 'accepted', 'email@example.invalid'],
    ['login', 'accepted', 0],
    ['login', 'accepted', false],
    ['login', 'accepted', 1.5],
    ['login', 'accepted', 1, 2147483648],
  ]) {
    assert.throws(() => securityEvent(...args), /Evento de segurança inválido/);
  }
});

test('auditoria usa somente parâmetros e exige inserção confirmada', async () => {
  const calls = [];
  const client = {
    query: async (...args) => {
      calls.push(args);
      return { rowCount: 1 };
    },
  };
  await auditSecurity(client, 'logout', 'accepted', 1, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], insertSecurityEvent);
  assert.deepEqual(calls[0][1].slice(1), ['logout', 'accepted', 1, 1]);
  for (const rowCount of [0, null, 2]) {
    const failed = { query: async () => ({ rowCount }) };
    await assert.rejects(auditSecurity(failed, 'login', 'accepted'), /Auditoria não confirmada/);
  }
  await assert.rejects(
    auditSecurity(client, 'login', 'accepted', '1'),
    /Evento de segurança inválido/,
  );
  assert.equal(calls.length, 1);
});

test('escopo de conta normaliza caixa e espaços sem armazenar e-mail', () => {
  const key = createSecretKey(randomBytes(32));
  const first = accountScope(key, 'probe@example.invalid');
  assert.match(first, /^account:[0-9a-f]{64}$/);
  assert.equal(accountScope(key, ' PROBE@example.invalid '), first);
  assert.notEqual(accountScope(key, 'other@example.invalid'), first);
  assert.notEqual(accountScope(createSecretKey(randomBytes(32)), 'probe@example.invalid'), first);
});

test('escopo recusa chave inválida e entrada acima do limite', () => {
  const key = createSecretKey(randomBytes(32));
  assert.throws(() => accountScope(key, 'a'.repeat(255)));
  assert.throws(() => accountScope(key, null));
  assert.throws(() => accountScope(randomBytes(32), 'probe@example.invalid'));
  assert.throws(() => accountScope(createSecretKey(randomBytes(16)), 'probe@example.invalid'));
});
