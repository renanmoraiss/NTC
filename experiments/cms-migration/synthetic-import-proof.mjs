import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { getPayload } from 'payload';
import config from './payload.config.mjs';
import { runSyntheticImport } from './synthetic-import.mjs';

// The configuration performs the disposable database guard before initialization.
const payload = await getPayload({ config });
try {
  for (const collection of ['users', 'categories', 'entries']) {
    const found = await payload.find({ collection, limit: 1, depth: 0,
      overrideAccess: true, ...(collection === 'users' ? {} : { draft: true }) });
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
      const docs = await payload.find({ collection, limit: 2, depth: 0, draft: true, overrideAccess: true });
      const versions = await payload.findVersions({ collection, limit: 1, overrideAccess: true });
      result.push([docs.totalDocs, versions.totalDocs]);
    }
    return result;
  };
  const empty = await counts();
  assert.deepEqual(empty, [[0, 0], [0, 0]]);
  await assert.rejects(runSyntheticImport(payload, user.id, { failAfterFirst: true }), /Injected synthetic failure/);
  assert.deepEqual(await counts(), empty);
  assert.deepEqual(await runSyntheticImport(payload, user.id), { created: 2, unchanged: 0 });
  const first = await counts();
  assert.equal(first[0][0], 1);
  assert.equal(first[1][0], 1);
  assert.ok(first.every((item) => item[1] >= 1));
  assert.deepEqual(await runSyntheticImport(payload, user.id), { created: 0, unchanged: 2 });
  assert.deepEqual(await counts(), first);
  const categories = await payload.find({ collection: 'categories', draft: true, overrideAccess: true, depth: 0 });
  const entries = await payload.find({ collection: 'entries', draft: true, overrideAccess: true, depth: 0 });
  assert.equal(categories.docs[0]._status, 'draft');
  assert.equal(entries.docs[0]._status, 'draft');
  assert.deepEqual(entries.docs[0].categories, [categories.docs[0].id]);
  console.log('Synthetic transaction, rollback and repeated import proof passed.');
} finally {
  await payload.destroy();
}
