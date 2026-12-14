// Serializable snapshot simulation; does not implement PostgreSQL or Payload semantics.
export function fakeBatchPayload({
  commitMode = 'normal',
  disabled = false,
  rollbackFails = false,
} = {}) {
  let rows = [];
  let epoch = 0;
  let nextTx = 0;
  let nextId = 0;
  const active = new Map();
  const calls = [];
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const scope = (opts, requireTransaction = true) => {
    if (opts.overrideAccess !== true) throw new Error('Access mode mismatch');
    if (!opts.req && !requireTransaction) return null;
    const state = active.get(opts.req?.transactionID);
    if (!state) throw new Error('Missing transaction scope');
    return state;
  };
  return {
    calls,
    rows: () => rows,
    db: {
      async beginTransaction() {
        calls.push('begin');
        if (disabled) return null;
        const tx = ++nextTx;
        active.set(tx, { epoch, rows: copy(rows), dirty: false });
        return tx;
      },
      async commitTransaction(tx) {
        calls.push('commit');
        const state = active.get(tx);
        if (!state) throw new Error('Invalid transaction');
        if (commitMode === 'silent-rollback') {
          active.delete(tx);
          return;
        }
        if (commitMode === 'throw-before') throw new Error('Commit response failed');
        if (state.dirty && state.epoch !== epoch) throw new Error('Serialization conflict');
        if (state.dirty) {
          rows = state.rows;
          epoch++;
        }
        active.delete(tx);
        if (commitMode === 'throw-after') throw new Error('Commit response lost');
      },
      async rollbackTransaction(tx) {
        calls.push('rollback');
        active.delete(tx);
        if (rollbackFails) throw new Error('Rollback response failed');
      },
    },
    async findByID(opts) {
      scope(opts);
      return {
        id: 1,
        email: 'import-batch-proof@example.invalid',
        role: 'author',
        status: 'active',
      };
    },
    async find(opts) {
      const state = scope(opts, false);
      if (opts.draft !== true || opts.depth !== 0) throw new Error('Draft depth mismatch');
      if (!state) calls.push('verify');
      const docs = (state ? state.rows : rows).filter(
        (row) => row.collection === opts.collection && row.slug === opts.where.slug.equals,
      );
      return { docs: copy(docs), totalDocs: docs.length };
    },
    async create(opts) {
      const state = scope(opts);
      if (opts.draft !== true || opts.data._status !== 'draft') throw new Error('Draft required');
      if (
        state.rows.some((row) => row.collection === opts.collection && row.slug === opts.data.slug)
      )
        throw new Error('Unique slug conflict');
      const row = { ...copy(opts.data), collection: opts.collection, id: ++nextId };
      state.rows.push(row);
      state.dirty = true;
      calls.push('create');
      return copy(row);
    },
  };
}
