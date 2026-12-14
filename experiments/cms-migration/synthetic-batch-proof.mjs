import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { getPayload } from 'payload';
import config from './payload.config.mjs';
import { runSyntheticBatch } from './synthetic-batch.mjs';

// Requires a new, migrated disposable database. Never reuse the earlier proof.
const payload = await getPayload({ config });
const collections = [
  'categories',
  'entries',
  'services',
  'laboratories',
  'equipment',
  'people',
  'partners',
  'publications',
  'projects',
  'media',
];
try {
  const users = await payload.find({
    collection: 'users',
    limit: 1,
    depth: 0,
    overrideAccess: true,
  });
  assert.equal(users.totalDocs, 0, 'Fresh database required');
  const counts = async () => {
    const rows = [];
    for (const collection of collections) {
      const docs = await payload.find({
        collection,
        limit: 3,
        depth: 0,
        draft: true,
        overrideAccess: true,
      });
      const versions = await payload.findVersions({ collection, limit: 1, overrideAccess: true });
      rows.push([docs.totalDocs, versions.totalDocs]);
    }
    return rows;
  };
  const empty = await counts();
  assert.ok(empty.every(([docs, versions]) => docs === 0 && versions === 0));
  const owner = await payload.create({
    collection: 'users',
    data: {
      email: 'import-batch-proof@example.invalid',
      password: randomBytes(32).toString('hex'),
      role: 'author',
      status: 'active',
    },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  for (const position of [1, 5, 10]) {
    await assert.rejects(
      runSyntheticBatch(payload, owner.id, { failAfter: position }),
      /Injected synthetic batch failure/,
    );
    assert.deepEqual(await counts(), empty, 'Rollback must include versions');
  }
  const results = await Promise.allSettled(
    Array.from({ length: 4 }, () => runSyntheticBatch(payload, owner.id)),
  );
  const completed = results.filter((item) => item.status === 'fulfilled');
  assert.ok(completed.length >= 1, 'No independently confirmed batch');
  assert.equal(
    completed.reduce((sum, item) => sum + item.value.created, 0),
    10,
  );
  assert.ok(completed.every((item) => item.value.verified === 10));
  for (const item of results) {
    if (item.status !== 'rejected') continue;
    const queue = [item.reason];
    const seen = new Set();
    let recognized = false;
    while (queue.length) {
      const error = queue.pop();
      if (!error || typeof error !== 'object' || seen.has(error)) continue;
      seen.add(error);
      if (['40001', '23505', '40P01'].includes(error.code)) recognized = true;
      if (error.cause) queue.push(error.cause);
      if (Array.isArray(error.errors)) queue.push(...error.errors);
    }
    assert.ok(recognized, 'Unexpected concurrent rejection');
  }
  const first = await counts();
  assert.deepEqual(
    first.map(([docs]) => docs),
    [2, 1, 1, 1, 1, 1, 1, 1, 1, 0],
  );
  assert.ok(first.slice(0, 9).every(([docs, versions]) => versions >= docs));
  assert.deepEqual(first[9], [0, 0]);
  assert.deepEqual(await runSyntheticBatch(payload, owner.id), {
    created: 0,
    unchanged: 10,
    verified: 10,
  });
  assert.deepEqual(await counts(), first, 'Replay must not create versions');
  const projects = await payload.find({
    collection: 'projects',
    draft: true,
    depth: 0,
    overrideAccess: true,
    limit: 2,
  });
  assert.equal(projects.totalDocs, 1);
  const project = projects.docs[0];
  await payload.update({
    collection: 'projects',
    id: project.id,
    data: { description: 'Synthetic editorial conflict' },
    draft: true,
    overrideAccess: true,
  });
  const edited = await counts();
  await assert.rejects(runSyntheticBatch(payload, owner.id), /Synthetic batch conflict/);
  assert.deepEqual(await counts(), edited);
  const reread = await payload.findByID({
    collection: 'projects',
    id: project.id,
    draft: true,
    depth: 0,
    overrideAccess: true,
  });
  assert.equal(reread.description, 'Synthetic editorial conflict');
  console.log('Concurrent synthetic batch attempts:', {
    completed: completed.length,
    rejected: results.length - completed.length,
  });
  console.log('Synthetic batch: 10 drafts, nine collections, zero media writes.');
  console.log('Rollback, versions, replay, contention and conflict proof passed.');
} finally {
  await payload.destroy();
}
