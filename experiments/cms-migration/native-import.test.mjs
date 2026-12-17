import assert from 'node:assert/strict';
import test from 'node:test';
import { writeReviewedDrafts } from './native-import.mjs';

const names = ['categories', 'entries', 'services', 'laboratories', 'equipment', 'people', 'partners', 'publications', 'projects', 'media'];
const definitions = names.map((slug) => ({
  slug,
  fields: [
    { name: 'slug', type: 'text', required: true },
    { name: 'title', type: 'text', required: true },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true },
    ...(slug === 'entries' ? [{ name: 'categories', type: 'relationship', relationTo: 'categories', hasMany: true }] : []),
  ],
}));
function fixture() {
  const record = (collection, slug) => ({
    id: collection + ':' + slug,
    collection,
    lookup: { field: 'slug', value: slug },
    fields: { slug, title: slug },
    bindings: [],
    body: null,
    media: null,
    sourceFingerprint: 'a'.repeat(64),
    candidateFingerprint: 'b'.repeat(64),
  });
  const category = record('categories', 'category');
  const entry = record('entries', 'entry');
  entry.bindings.push({ field: 'categories', many: true, targets: [category.id] });
  return [category, entry];
}

// Transactional simulation: no connection to Payload or PostgreSQL.
function fake({ failCreate = false, commitMode = 'normal', ownerChanges = false } = {}) {
  let committed = [];
  let pending;
  let seq = 0;
  let begins = 0;
  let rollbacks = 0;
  const state = (req) => {
    if (!req) return committed;
    assert.equal(req.transactionID, 1);
    assert.ok(pending);
    return pending;
  };
  return {
    rows: () => committed,
    stats: () => ({ begins, rollbacks }),
    db: {
      async beginTransaction() {
        begins++;
        pending = structuredClone(committed);
        return 1;
      },
      async rollbackTransaction() {
        rollbacks++;
        pending = undefined;
      },
      async commitTransaction() {
        if (commitMode === 'throw') throw new Error('Commit response lost');
        if (commitMode !== 'silent') committed = pending;
        pending = undefined;
      },
    },
    async findByID({ req }) {
      state(req);
      return { id: 1, role: 'author', status: ownerChanges && req ? 'inactive' : 'active' };
    },
    async find({ collection, where, req }) {
      const [key] = Object.keys(where);
      const docs = state(req)
        .filter((row) => row.collection === collection && row.doc[key] === where[key].equals)
        .map((row) => structuredClone(row.doc));
      return { docs, totalDocs: docs.length };
    },
    async create({ collection, data, req }) {
      assert.ok(req);
      if (failCreate && collection === 'entries') throw new Error('Injected write failure');
      const doc = { ...structuredClone(data), id: ++seq };
      state(req).push({ collection, doc });
      return structuredClone(doc);
    },
  };
}
const run = (payload, records = fixture()) => writeReviewedDrafts(payload, definitions, records, 1);

test('transaction creates documents and provenance, then replay preserves physical IDs', async () => {
  const payload = fake();
  const records = fixture();
  const before = structuredClone(records);
  assert.deepEqual(await run(payload, records), { created: 2, unchanged: 0, verified: 2 });
  const rows = structuredClone(payload.rows());
  assert.equal(rows.length, 4);
  assert.equal(rows.filter((row) => row.collection === 'import-provenance').length, 2);
  assert.deepEqual(rows.find((row) => row.collection === 'entries').doc.categories, [rows[0].doc.id]);
  assert.deepEqual(await run(payload, records), { created: 0, unchanged: 2, verified: 2 });
  assert.deepEqual(payload.rows(), rows);
  assert.deepEqual(records, before);
});

test('validation precedes writes and owner is checked again in the transaction', async () => {
  const payload = fake();
  const records = fixture();
  records[0].fields.owner = 9;
  await assert.rejects(run(payload, records), /Invalid reviewed migration data/);
  assert.deepEqual(payload.stats(), { begins: 0, rollbacks: 0 });
  const changed = fake({ ownerChanges: true });
  await assert.rejects(run(changed), /Native editorial owner unavailable/);
  assert.deepEqual(changed.stats(), { begins: 1, rollbacks: 1 });
  assert.deepEqual(changed.rows(), []);
});

test('rolls back partial writes and rejects editorial conflicts without overwriting', async () => {
  const failing = fake({ failCreate: true });
  await assert.rejects(run(failing), /Injected write failure/);
  assert.deepEqual(failing.rows(), []);
  assert.equal(failing.stats().rollbacks, 1);
  const payload = fake();
  await run(payload);
  payload.rows()[0].doc.title = 'Edited';
  const before = structuredClone(payload.rows());
  await assert.rejects(run(payload), /Persisted content differs/);
  assert.deepEqual(payload.rows(), before);
});

test('uncertain or silently reverted commits never report success', async () => {
  for (const mode of ['throw', 'silent']) {
    const payload = fake({ commitMode: mode });
    await assert.rejects(run(payload), /commit (unknown|not independently confirmed)/);
    assert.equal(payload.stats().rollbacks, 0);
    assert.deepEqual(payload.rows(), []);
  }
});
