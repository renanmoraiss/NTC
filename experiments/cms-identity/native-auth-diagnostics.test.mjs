import assert from 'node:assert/strict';
import test from 'node:test';
import { describeNativeFailure } from './native-auth-diagnostics.mts';

test('diagnóstico tipado conserva metadados permitidos e não serializa dados sensíveis', () => {
  const cause = Object.assign(new Error('synthetic-secret'), { name: 'DatabaseError', code: '42703', status: 403 });
  const error = { name: 'DrizzleQueryError', cause, message: 'synthetic-secret', query: 'synthetic-query' };
  assert.equal(describeNativeFailure(error), 'DrizzleQueryError/unknown/unknown -> DatabaseError/42703/403');
  assert.equal(describeNativeFailure({ name: 'private', code: 'private', status: '403' }), 'unknown/unknown/unknown');
  assert.equal(describeNativeFailure(null), 'unknown');
  assert.equal(describeNativeFailure('private'), 'unknown/unknown/unknown');
});
test('diagnóstico tipado limita causas e termina ciclos', () => {
  const first = { name: 'Error' };
  const second = { name: 'TypeError', cause: first };
  first.cause = second;
  assert.equal(describeNativeFailure(first), 'Error/unknown/unknown -> TypeError/unknown/unknown');
  let error = { name: 'Error' };
  for (let i = 0; i < 8; i++) error = { name: 'Error', cause: error };
  assert.equal(describeNativeFailure(error), Array(4).fill('Error/unknown/unknown').join(' -> '));
});
