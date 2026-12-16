import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSqlPositiveSafeInteger } from './native-sql-numeric-contract.mts';

test('numeric SQL aceita somente inteiros positivos seguros em texto', () => {
  for (const [input, expected] of [['1', 1], ['2147483647', 2147483647], ['2147483648', 2147483648], ['9007199254740991', Number.MAX_SAFE_INTEGER]]) {
    assert.equal(parseSqlPositiveSafeInteger(input), expected);
  }
});

test('numeric SQL recusa coerções, valores fracionários e overflow', () => {
  for (const input of [null, undefined, 1, 1n, true, {}, ['1'], '', '0', '-1', '+1', '01', '1.0', '1e2', ' 1', '1 ', 'NaN', 'Infinity', '9007199254740992', '9'.repeat(400)]) {
    assert.equal(parseSqlPositiveSafeInteger(input), null);
  }
});
