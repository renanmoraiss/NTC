import assert from 'node:assert/strict';
import test from 'node:test';
import { proveAdoptionInspection, readAdoptionFixtureId } from './native-adoption-inspection-ci.mts';

test('adoption fixture identifiers reject malformed database rows', () => {
  assert.equal(readAdoptionFixtureId({ id: 42 }), 42);
  for (const row of [null, {}, { id: '42' }, { id: 0 }, { id: -1 }, { id: 1.5 }, { id: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.throws(() => readAdoptionFixtureId(row));
  }
});

test('schema mismatch prevents inspection or writes', async () => {
  const calls = [];
  const client = {
    async query(sql) {
      calls.push(sql);
      return { rowCount: sql.startsWith('SELECT') ? 10 : null, rows: [{ column_name: 'source_date', data_type: 'timestamp with time zone' }] };
    },
  };
  await assert.rejects(proveAdoptionInspection(client, { ownId: 1, draftId: 2, owner: 3 }, {
    inspect: async () => { throw Error('unexpected inspection'); },
    writeStructure: async () => { throw Error('unexpected write'); },
  }), { code: 'ERR_ASSERTION' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0], 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.match(calls[1], /information_schema.columns/);
});
