import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { getPayload } from 'payload';
import config from './payload.config.mjs';
import { runSyntheticImport } from './synthetic-import.mjs';

// The configuration performs the disposable database guard before initialization.
const payload = await getPayload({ config });
try {
  for (const collection of ['users', 'categories', 'entries']) {
    const found = await payload.find({
      collection,
      limit: 1,
      depth: 0,
      overrideAccess: true,
      ...(collection === 'users' ? {} : { draft: true }),
    });
    assert.equal(found.totalDocs, 0, 'Proof requires fresh migrated database');
  }
  const user = await payload.create({
    collection: 'users',
    data: {
      email: 'import-proof@example.invalid',
      password: randomBytes(32).toString('hex'),
      role: 'author',
      status: 'active',
    },
    disableVerificationEmail: true,
    overrideAccess: true,
  });
  const counts = async () => {
    const result = [];
    for (const collection of ['categories', 'entries']) {
      const docs = await payload.find({
        collection,
        limit: 2,
        depth: 0,
        draft: true,
        overrideAccess: true,
      });
      const versions = await payload.findVersions({ collection, limit: 1, overrideAccess: true });
      result.push([docs.totalDocs, versions.totalDocs]);
    }
    return result;
  };
  const empty = await counts();
  assert.deepEqual(empty, [
    [0, 0],
    [0, 0],
  ]);
  await assert.rejects(
    runSyntheticImport(payload, user.id, { failAfterFirst: true }),
    /Injected synthetic failure/,
  );
  assert.deepEqual(await counts(), empty);
  // Four simultaneous attempts on a fresh database; no automatic retry.
  const race = await Promise.allSettled(
    Array.from({ length: 4 }, () => runSyntheticImport(payload, user.id)),
  );
  const completed = race.filter((item) => item.status === 'fulfilled');
  assert.ok(completed.length >= 1, 'No independently confirmed import');
  assert.equal(
    completed.reduce((sum, item) => sum + item.value.created, 0),
    2,
  );
  assert.ok(completed.every((item) => item.value.created + item.value.unchanged === 2));
  // Rejections are evidence, not ignored success. Record only safe counts.
  console.log('Concurrent synthetic attempts:', {
    completed: completed.length,
    rejected: race.length - completed.length,
  });
  for (const item of race) {
    if (item.status === 'rejected') {
      // Reject unexpected failures instead of treating all errors as contention.
      const chain = [item.reason];
      const seen = new Set();
      let contention = false;
      while (chain.length) {
        const error = chain.pop();
        if (!error || typeof error !== 'object' || seen.has(error)) continue;
        seen.add(error);
        if (['40001', '23505', '40P01'].includes(error.code)) contention = true;
        if (error.cause) chain.push(error.cause);
        if (Array.isArray(error.errors)) chain.push(...error.errors);
      }
      assert.ok(contention, 'Concurrent failure without recognized SQLSTATE');
    }
  }
  const first = await counts();
  assert.equal(first[0][0], 1);
  assert.equal(first[1][0], 1);
  assert.ok(first.every((item) => item[1] >= 1));
  assert.deepEqual(await runSyntheticImport(payload, user.id), { created: 0, unchanged: 2 });
  assert.deepEqual(await counts(), first);
  const categories = await payload.find({
    collection: 'categories',
    draft: true,
    overrideAccess: true,
    depth: 0,
  });
  const entries = await payload.find({
    collection: 'entries',
    draft: true,
    overrideAccess: true,
    depth: 0,
  });
  assert.equal(categories.docs[0]._status, 'draft');
  assert.equal(entries.docs[0]._status, 'draft');
  assert.deepEqual(entries.docs[0].categories, [categories.docs[0].id]);
  // Deliberate divergence in the disposable fixture only.
  await payload.update({
    collection: 'entries',
    id: entries.docs[0].id,
    data: { title: 'Synthetic editorial change' },
    draft: true,
    overrideAccess: true,
  });
  const edited = await counts();
  await assert.rejects(runSyntheticImport(payload, user.id), /Synthetic record conflict/);
  assert.deepEqual(await counts(), edited);
  const reread = await payload.findByID({
    collection: 'entries',
    id: entries.docs[0].id,
    draft: true,
    depth: 0,
    overrideAccess: true,
  });
  assert.equal(reread.title, 'Synthetic editorial change');
  console.log('Synthetic transaction, rollback, contention and conflict proof passed.');
} finally {
  await payload.destroy();
}
