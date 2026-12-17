import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createProvenanceCollection,
  provenanceCollection,
  runProvenanceProof,
} from './provenance-proof.mjs';

function fake({ commitMode = 'normal' } = {}) {
  let rows = [];
  let seq = 0;
  let txSeq = 0;
  let epoch = 0;
  const transactions = new Map();
  const clone = (value) => structuredClone(value);
  const state = (opts) => {
    assert.equal(opts.overrideAccess, true);
    if (!opts.req) return { rows };
    const tx = transactions.get(opts.req.transactionID);
    assert.ok(tx, 'Transaction scope missing');
    return tx;
  };
  return {
    rows: () => rows,
    db: {
      async beginTransaction() {
        const tx = ++txSeq;
        transactions.set(tx, { rows: clone(rows), epoch, dirty: false });
        return tx;
      },
      async rollbackTransaction(tx) {
        transactions.delete(tx);
      },
      async commitTransaction(tx) {
        const pending = transactions.get(tx);
        assert.ok(pending);
        if (commitMode === 'throw-before') throw new Error('Commit failed');
        if (pending.dirty && pending.epoch !== epoch) throw new Error('Serialization conflict');
        if (pending.dirty && commitMode !== 'silent-rollback') {
          rows = pending.rows;
          epoch++;
        }
        transactions.delete(tx);
        if (commitMode === 'throw-after') throw new Error('Response lost');
      },
    },
    async findByID(opts) {
      state(opts);
      return {
        id: 1,
        email: 'import-provenance-proof@example.invalid',
        role: 'author',
        status: 'active',
      };
    },
    async find(opts) {
      const [field] = Object.keys(opts.where);
      const docs = state(opts).rows.filter(
        (row) => row.collection === opts.collection && row[field] === opts.where[field].equals,
      );
      return { docs: clone(docs), totalDocs: docs.length };
    },
    async create(opts) {
      assert.ok(opts.req);
      const pending = state(opts);
      const keys =
        opts.collection === provenanceCollection ? ['logicalKey', 'physicalKey'] : ['slug'];
      if (
        pending.rows.some(
          (row) =>
            row.collection === opts.collection && keys.some((key) => row[key] === opts.data[key]),
        )
      )
        throw new Error('Unique conflict');
      const row = { ...clone(opts.data), id: ++seq, collection: opts.collection };
      pending.rows.push(row);
      pending.dirty = true;
      return clone(row);
    },
  };
}

test('coleção experimental possui chaves únicas e acesso fechado', () => {
  const collection = createProvenanceCollection();
  assert.equal(collection.endpoints, false);
  assert.ok(Object.values(collection.access).every((check) => check() === false));
  assert.deepEqual(
    collection.fields.filter((field) => field.unique).map((field) => field.name),
    ['logicalKey', 'physicalKey'],
  );
  assert.notEqual(
    collection.fields.find((field) => field.name === 'documentId').validate(1.5),
    true,
  );
});

test('documentos e proveniência são criados juntos e replay preserva IDs', async () => {
  const payload = fake();
  assert.deepEqual(await runProvenanceProof(payload, 1), { created: 2, unchanged: 0, verified: 2 });
  const first = structuredClone(payload.rows());
  assert.equal(first.length, 4);
  assert.equal(first.filter((row) => row.collection === provenanceCollection).length, 2);
  assert.deepEqual(await runProvenanceProof(payload, 1), { created: 0, unchanged: 2, verified: 2 });
  assert.deepEqual(payload.rows(), first);
});

test('rollback em três pontos não conserva documento ou proveniência parcial', async () => {
  for (const failAfter of ['document', 'provenance', 'batch']) {
    const payload = fake();
    await assert.rejects(
      runProvenanceProof(payload, 1, { failAfter }),
      /Injected provenance proof failure/,
    );
    assert.deepEqual(payload.rows(), []);
  }
});

test('registro sem proveniência, identidade reversa divergente e edição não são adotados', async () => {
  for (const change of ['unmanaged', 'reverse', 'editorial']) {
    const payload = fake();
    await runProvenanceProof(payload, 1);
    const rows = payload.rows();
    if (change === 'unmanaged')
      rows.splice(
        rows.findIndex((row) => row.collection === provenanceCollection),
        1,
      );
    if (change === 'reverse')
      rows.find((row) => row.collection === provenanceCollection).physicalKey = 'categories:999';
    if (change === 'editorial') rows.find((row) => row.collection === 'entries').summary = 'Edited';
    const before = structuredClone(rows);
    await assert.rejects(runProvenanceProof(payload, 1), /provenance.*conflict/);
    assert.deepEqual(payload.rows(), before);
  }
});

test('commit incerto ou silenciosamente revertido não retorna sucesso', async () => {
  for (const mode of ['throw-before', 'throw-after', 'silent-rollback']) {
    const payload = fake({ commitMode: mode });
    await assert.rejects(
      runProvenanceProof(payload, 1),
      /commit.*(unknown|not independently confirmed)/,
    );
    assert.equal(payload.rows().length, mode === 'throw-after' ? 4 : 0);
  }
});

test('32 chamadas concorrentes simuladas preservam apenas um lote', async () => {
  const payload = fake();
  const attempts = await Promise.allSettled(
    Array.from({ length: 32 }, () => runProvenanceProof(payload, 1)),
  );
  const completed = attempts.filter((item) => item.status === 'fulfilled');
  assert.equal(
    completed.reduce((sum, item) => sum + item.value.created, 0),
    2,
  );
  assert.equal(payload.rows().length, 4);
  assert.ok(
    attempts
      .filter((item) => item.status === 'rejected')
      .every((item) => /commit unknown/.test(item.reason.message)),
  );
});

test('reverse lookup must match the entire logical row, before and after commit', async () => {
  for (const phase of ['transaction', 'independent']) {
    for (const field of ['operationFingerprint', 'dataFingerprint', 'logicalKey', 'documentId']) {
      const payload = fake();
      const find = payload.find;
      payload.find = async (opts) => {
        const result = await find(opts);
        if (
          opts.collection === provenanceCollection &&
          Object.hasOwn(opts.where, 'physicalKey') &&
          Boolean(opts.req) === (phase === 'transaction') &&
          result.docs.length === 1
        ) {
          result.docs[0][field] = field === 'documentId' ? 999 : 'different';
        }
        return result;
      };
      await assert.rejects(
        runProvenanceProof(payload, 1),
        phase === 'transaction' ? /reverse identity conflict/ : /commit not independently confirmed/,
      );
      assert.equal(payload.rows().length, phase === 'transaction' ? 0 : 4);
    }
  }
});

test('uncertain commit never attempts a blind rollback or retry', async () => {
  for (const commitMode of ['throw-before', 'throw-after']) {
    const payload = fake({ commitMode });
    let rollbackCalls = 0;
    let commitCalls = 0;
    const rollback = payload.db.rollbackTransaction;
    const commit = payload.db.commitTransaction;
    payload.db.rollbackTransaction = async (tx) => { rollbackCalls++; return rollback(tx); };
    payload.db.commitTransaction = async (tx) => { commitCalls++; return commit(tx); };
    await assert.rejects(runProvenanceProof(payload, 1), /commit unknown; reconcile before retry/);
    assert.equal(commitCalls, 1);
    assert.equal(rollbackCalls, 0);
    assert.equal(payload.rows().length, commitMode === 'throw-after' ? 4 : 0);
  }
});
