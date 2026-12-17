import assert from 'node:assert/strict';
import test from 'node:test';
import { assertWithdrawnRevision } from './cms-native-navigation-history.mts';

test('withdrawal advances a valid publication revision', () => {
  assert.doesNotThrow(() => assertWithdrawnRevision({ revision: 5 }, 4));
});

test('withdrawal rejects malformed, stale and non-integer revisions', () => {
  for (const value of [null, {}, { revision: '5' }, { revision: 4 }, { revision: 3 }, { revision: 4.5 }, { revision: Infinity }]) {
    assert.throws(() => assertWithdrawnRevision(value, 4));
  }
});
