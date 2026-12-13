import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { getPayload } from 'payload';
import config from './payload.config.mjs';
import { provenanceCollection, runProvenanceProof } from './provenance-proof.mjs';

assert.equal(process.argv.length, 2, 'No arguments accepted');
const payload = await getPayload({ config });
const count = async (collection, draft = false) =>
  (
    await payload.find({
      collection,
      limit: 1,
      depth: 0,
      overrideAccess: true,
      ...(draft ? { draft: true } : {}),
    })
  ).totalDocs;
const versions = async (collection) =>
  (await payload.findVersions({ collection, limit: 1, overrideAccess: true })).totalDocs;
const counts = async () => [
  await count('categories', true),
  await count('entries', true),
  await count(provenanceCollection),
  await versions('categories'),
  await versions('entries'),
];

try {
  assert.equal(await count('users'), 0, 'Fresh database required');
  assert.equal(await count(provenanceCollection), 0, 'Fresh provenance required');
  for (const collection of config.collections) {
    if (collection.slug === 'users' || !collection.versions) continue;
    assert.equal(await count(collection.slug, true), 0, 'Fresh content required');
    assert.equal(await versions(collection.slug), 0, 'Fresh versions required');
  }
  const owner = await payload.create({
    collection: 'users',
    data: {
      email: 'import-provenance-proof@example.invalid',
      password: randomBytes(32).toString('hex'),
      role: 'author',
      status: 'active',
    },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  for (const failAfter of ['document', 'provenance', 'batch']) {
    await assert.rejects(
      runProvenanceProof(payload, owner.id, { failAfter }),
      /Injected provenance proof failure/,
    );
    assert.deepEqual(
      await counts(),
      [0, 0, 0, 0, 0],
      'Rollback must include documents, versions and provenance',
    );
  }
  const attempts = await Promise.allSettled(
    Array.from({ length: 4 }, () => runProvenanceProof(payload, owner.id)),
  );
  const completed = attempts.filter((item) => item.status === 'fulfilled');
  assert.ok(completed.length > 0);
  assert.equal(
    completed.reduce((sum, item) => sum + item.value.created, 0),
    2,
  );
  assert.ok(completed.every((item) => item.value.verified === 2));
  for (const item of attempts) {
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
  assert.deepEqual(first.slice(0, 3), [1, 1, 2]);
  assert.ok(first[3] >= 1 && first[4] >= 1);
  assert.deepEqual(await runProvenanceProof(payload, owner.id), {
    created: 0,
    unchanged: 2,
    verified: 2,
  });
  assert.deepEqual(await counts(), first, 'Replay must not add versions or provenance');
  const entry = (
    await payload.find({
      collection: 'entries',
      draft: true,
      depth: 0,
      limit: 2,
      overrideAccess: true,
    })
  ).docs[0];
  await payload.update({
    collection: 'entries',
    id: entry.id,
    draft: true,
    overrideAccess: true,
    data: { summary: 'Synthetic editorial divergence' },
  });
  const edited = await counts();
  await assert.rejects(runProvenanceProof(payload, owner.id), /Synthetic provenance conflict/);
  assert.deepEqual(await counts(), edited);
  assert.equal(
    (
      await payload.findByID({
        collection: 'entries',
        id: entry.id,
        draft: true,
        depth: 0,
        overrideAccess: true,
      })
    ).summary,
    'Synthetic editorial divergence',
  );
  console.log('Concurrent provenance attempts:', {
    completed: completed.length,
    rejected: attempts.length - completed.length,
  });
  console.log('Synthetic provenance: two drafts, two provenance rows.');
  console.log('Atomic rollback, replay, concurrency and editorial conflict passed.');
} finally {
  await payload.destroy();
}
