import assert from 'node:assert/strict';
import test from 'node:test';
import { proveAdoptionConcurrency } from './native-adoption-concurrency-ci.mts';

test('invalid seeded ID aborts before writing structure or acquiring a second connection', async () => {
  const calls = [];
  const inspection = {
    async query(sql) {
      calls.push(sql);
      return { rowCount: sql.startsWith('INSERT') ? 1 : null, rows: [{ id: 'invalid' }] };
    },
  };
  const unexpected = async () => { throw Error('unexpected port'); };
  await assert.rejects(proveAdoptionConcurrency(inspection, 3, {
    connect: unexpected, inspect: unexpected, revalidate: unexpected, writeStructure: unexpected,
  }), { code: 'ERR_ASSERTION' });
  assert.equal(calls.length, 3);
  assert.equal(calls[0], 'BEGIN');
  assert.match(calls[1], /native-adoption-pin-ci/);
  assert.equal(calls[2], 'ROLLBACK');
});

test('structure failure rolls back and cleans only the exact seeded pair', async () => {
  const calls = [];
  const inspection = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.startsWith('INSERT INTO public.entries ')) return { rowCount: 1, rows: [{ id: 11 }] };
      if (sql.startsWith('INSERT INTO public._entries_v')) return { rowCount: 1, rows: [{ id: 22 }] };
      return { rowCount: 0, rows: [] };
    },
  };
  const unexpected = async () => { throw Error('unexpected port'); };
  await assert.rejects(proveAdoptionConcurrency(inspection, 3, {
    connect: unexpected, inspect: unexpected, revalidate: unexpected,
    async writeStructure() { throw Error('synthetic structure failure'); },
  }), /synthetic structure failure/);
  const deletes = calls.filter(({ sql }) => sql.startsWith('DELETE'));
  assert.deepEqual(deletes.map(({ values }) => values), [[22, 11], [11, 'native-adoption-pin-ci']]);
  assert.ok(calls.some(({ sql }) => sql === 'ROLLBACK'));
  assert.equal(calls.at(-1).sql, 'COMMIT');
});
