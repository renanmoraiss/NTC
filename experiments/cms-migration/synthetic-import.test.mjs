import assert from 'node:assert/strict';
import test from 'node:test';
import { runSyntheticImport } from './synthetic-import.mjs';

function fakePayload({ disabled = false, rollbackFails = false, commitMode = 'normal' } = {}) {
  let committed = [];
  let epoch = 0;
  let nextId = 0;
  let nextTx = 0;
  const active = new Map();
  const calls = [];
  const check = (options, requireTx = true) => {
    if (options.overrideAccess !== true) throw new Error('Wrong access mode');
    if (!options.req && !requireTx) return null;
    const tx = active.get(options.req?.transactionID);
    if (!tx) throw new Error('Operation outside transaction');
    return tx;
  };
  return {
    calls,
    rows: () => committed,
    db: {
      async beginTransaction() {
        calls.push('begin');
        if (disabled) return null;
        const id = 'tx-' + ++nextTx;
        active.set(id, { rows: JSON.parse(JSON.stringify(committed)), epoch, dirty: false });
        return id;
      },
      async commitTransaction(id) {
        const tx = active.get(id);
        if (!tx) throw new Error('Wrong transaction');
        calls.push('commit');
        if (commitMode === 'silent-rollback') {
          active.delete(id);
          return;
        }
        if (commitMode === 'throw-before') throw new Error('Connection failed');
        if (tx.dirty && tx.epoch !== epoch) throw new Error('Serialization conflict');
        if (tx.dirty) {
          committed = tx.rows;
          epoch++;
        }
        active.delete(id);
        if (commitMode === 'throw-after') throw new Error('Acknowledgement lost');
      },
      async rollbackTransaction(id) {
        calls.push('rollback');
        active.delete(id);
        if (rollbackFails) throw new Error('Rollback failed');
      },
    },
    async findByID(options) {
      check(options);
      return { id: 1, email: 'import-proof@example.invalid', role: 'author', status: 'active' };
    },
    async find(options) {
      const tx = check(options, false);
      if (options.draft !== true) throw new Error('Draft required');
      if (!tx) calls.push('verify');
      const docs = (tx ? tx.rows : committed).filter(
        (row) => row.collection === options.collection && row.slug === options.where.slug.equals,
      );
      return { docs, totalDocs: docs.length };
    },
    async create(options) {
      const tx = check(options);
      if (options.draft !== true || options.data._status !== 'draft')
        throw new Error('Draft required');
      const row = { ...options.data, collection: options.collection, id: ++nextId };
      tx.rows.push(row);
      tx.dirty = true;
      calls.push('create');
      return row;
    },
  };
}

test('criação confirmada por leitura independente', async () => {
  const p = fakePayload();
  assert.equal((await runSyntheticImport(p, 1)).created, 2);
  assert.equal(p.rows()[1].categories[0], p.rows()[0].id);
  assert.equal(p.calls.filter((x) => x === 'verify').length, 2);
});

test('repetição não gera novas criações', async () => {
  const p = fakePayload();
  await runSyntheticImport(p, 1);
  const before = JSON.stringify(p.rows());
  assert.equal((await runSyntheticImport(p, 1)).unchanged, 2);
  assert.equal(JSON.stringify(p.rows()), before);
  assert.equal(p.calls.filter((x) => x === 'create').length, 2);
});

test('falha antes do commit reverte lote', async () => {
  const p = fakePayload();
  await assert.rejects(() => runSyntheticImport(p, 1, { failAfterFirst: true }), /Injected/);
  assert.equal(p.rows().length, 0);
  assert.equal((await runSyntheticImport(p, 1)).created, 2);
});

test('divergência permanece intacta', async () => {
  const p = fakePayload();
  await runSyntheticImport(p, 1);
  p.rows()[1].title = 'Edited';
  await assert.rejects(() => runSyntheticImport(p, 1), /conflict/);
  assert.equal(p.rows()[1].title, 'Edited');
});

test('transação indisponível bloqueia escrita', async () => {
  const p = fakePayload({ disabled: true });
  await assert.rejects(() => runSyntheticImport(p, 1), /Transactions required/);
  assert.equal(p.rows().length, 0);
});

test('identidade errada e falha de rollback', async () => {
  const p = fakePayload();
  await assert.rejects(() => runSyntheticImport(p, 2), /owner mismatch/);
  assert.equal(p.rows().length, 0);
  await assert.rejects(
    () => runSyntheticImport(fakePayload({ rollbackFails: true }), 1, { failAfterFirst: true }),
    /rollback failed/,
  );
});

test('commit silenciosamente revertido não retorna sucesso', async () => {
  const p = fakePayload({ commitMode: 'silent-rollback' });
  await assert.rejects(() => runSyntheticImport(p, 1), /not independently confirmed/);
  assert.equal(p.rows().length, 0);
});

test('commit rejeitado antes de persistir é incerto, sem retry', async () => {
  const p = fakePayload({ commitMode: 'throw-before' });
  await assert.rejects(() => runSyntheticImport(p, 1), /outcome unknown/);
  assert.equal(p.rows().length, 0);
  assert.equal(p.calls.filter((x) => x === 'begin').length, 1);
});

test('resposta perdida depois do commit não implica rollback', async () => {
  const p = fakePayload({ commitMode: 'throw-after' });
  await assert.rejects(() => runSyntheticImport(p, 1), /outcome unknown/);
  assert.equal(p.rows().length, 2);
  assert.equal(p.calls.filter((x) => x === 'begin').length, 1);
});

test('50 chamadas concorrentes simuladas preservam dois registros', async () => {
  const p = fakePayload();
  const results = await Promise.allSettled(
    Array.from({ length: 50 }, () => runSyntheticImport(p, 1)),
  );
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(
    results.filter((x) => x.status === 'rejected' && /outcome unknown/.test(x.reason.message))
      .length,
    49,
  );
  assert.equal(p.rows().length, 2);
  assert.equal((await runSyntheticImport(p, 1)).unchanged, 2);
});

test('leitura após commit rejeita identidade substituída', async () => {
  const p = fakePayload();
  const find = p.find;
  p.find = async (options) => {
    const r = await find(options);
    return options.req ? r : { ...r, docs: r.docs.map((d) => ({ ...d, id: d.id + 100 })) };
  };
  await assert.rejects(() => runSyntheticImport(p, 1), /not independently confirmed/);
  assert.equal(p.rows().length, 2);
});
