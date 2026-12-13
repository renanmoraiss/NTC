import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { getPayload } from 'payload';
import config from './payload.config.mjs';
import { decodeMedia, reconcileProofMedia, storeProofMedia } from './media-storage-proof.mjs';

assert.equal(process.argv.length, 2, 'No arguments accepted');
const root = join(import.meta.dirname, 'proof-objects');
const stat = lstatSync(root);
assert.ok(stat.isDirectory() && !stat.isSymbolicLink());
assert.deepEqual(readdirSync(root), [], 'Fresh object directory required');
const options = { depth: 0, overrideAccess: true, draft: true };
const sourcePath = 'synthetic/media-proof.png';
const title = 'Synthetic media proof';
const alt = 'Synthetic solid blue image';
const slug = 'import-media-proof-entry';
const bytes = await sharp({
  create: { width: 3, height: 2, channels: 3, background: '#336699' },
})
  .png()
  .toBuffer();
const metadata = await decodeMedia(bytes, 'image/png', sharp);
const pathDigest = createHash('sha256').update(JSON.stringify(sourcePath)).digest('hex');
const filename = 'ntc-' + pathDigest + '-' + metadata.sha256 + '.png';
const payload = await getPayload({ config });
const relationId = (value) => (value && typeof value === 'object' ? value.id : value);
const find = async (collection, req) => {
  const result = await payload.find({ collection, ...options, req, limit: 2 });
  assert.equal(result.docs.length, result.totalDocs, 'Unexpected additional records');
  return result.docs;
};
const versions = async (collection) =>
  (await payload.findVersions({ collection, overrideAccess: true, limit: 1 })).totalDocs;
const counts = async () => [
  (await find('media')).length,
  (await find('entries')).length,
  await versions('media'),
  await versions('entries'),
];

try {
  const users = await payload.find({ collection: 'users', limit: 1, overrideAccess: true });
  assert.equal(users.totalDocs, 0, 'Fresh database required');
  for (const collection of config.collections) {
    if (collection.slug === 'users') continue;
    if (!collection.versions) continue;
    assert.equal((await find(collection.slug)).length, 0, 'Fresh content required');
    assert.equal(await versions(collection.slug), 0, 'Fresh versions required');
  }
  const owner = await payload.create({
    collection: 'users',
    data: {
      email: 'import-media-proof@example.invalid',
      password: randomBytes(32).toString('hex'),
      role: 'author',
      status: 'active',
    },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  const mediaMatches = (doc) =>
    doc &&
    doc.filename === filename &&
    doc.title === title &&
    doc.alt === alt &&
    doc.sourcePath === sourcePath &&
    doc.sourceDigest === metadata.sha256 &&
    doc.rights === 'unverified' &&
    doc.mimeType === metadata.mime &&
    doc.filesize === metadata.bytes &&
    doc.width === metadata.width &&
    doc.height === metadata.height &&
    relationId(doc.owner) === owner.id &&
    doc._status === 'draft';
  const entryMatches = (doc, mediaId) =>
    doc &&
    doc.slug === slug &&
    doc.title === 'Synthetic entry with media' &&
    doc.kind === 'post' &&
    doc._status === 'draft' &&
    relationId(doc.owner) === owner.id &&
    relationId(doc.cover) === mediaId &&
    doc.body?.length === 1 &&
    doc.body[0].blockType === 'image' &&
    relationId(doc.body[0].media) === mediaId &&
    doc.body[0].alt === alt;
  const reconcile = async () => {
    const docs = await find('media');
    const expected = docs.map((doc) => {
      assert.ok(mediaMatches(doc), 'Unexpected persisted metadata');
      return {
        filename: doc.filename,
        sha256: doc.sourceDigest,
        mime: doc.mimeType,
        bytes: doc.filesize,
      };
    });
    return reconcileProofMedia(root, expected);
  };

  // Single writer proof: bytes first, then database transaction. No distributed atomicity.
  // Never remove a promoted object after an uncertain commit.
  const run = async (fail = false) => {
    const object = await storeProofMedia(root, filename, bytes, metadata.mime, sharp);
    const tx = await payload.db.beginTransaction();
    assert.ok(tx != null, 'Transactions required');
    const req = { transactionID: tx };
    let media;
    let entry;
    let created = false;
    try {
      const foundMedia = await find('media', req);
      const foundEntries = await find('entries', req);
      assert.ok(foundMedia.length <= 1 && foundEntries.length <= 1);
      if (foundMedia.length || foundEntries.length) {
        assert.equal(foundMedia.length, 1, 'Incomplete existing pair');
        assert.equal(foundEntries.length, 1, 'Incomplete existing pair');
        media = foundMedia[0];
        entry = foundEntries[0];
        assert.ok(mediaMatches(media) && entryMatches(entry, media.id), 'Synthetic media conflict');
      } else {
        media = await payload.create({
          collection: 'media',
          ...options,
          req,
          data: {
            owner: owner.id,
            title,
            alt,
            sourcePath,
            sourceDigest: metadata.sha256,
            rights: 'unverified',
            _status: 'draft',
          },
          file: {
            data: Buffer.from(bytes),
            name: filename,
            mimetype: metadata.mime,
            size: bytes.length,
          },
        });
        assert.ok(mediaMatches(media), 'Synthetic media creation mismatch');
        entry = await payload.create({
          collection: 'entries',
          ...options,
          req,
          data: {
            owner: owner.id,
            slug,
            title: 'Synthetic entry with media',
            kind: 'post',
            cover: media.id,
            body: [{ blockType: 'image', media: media.id, alt }],
            _status: 'draft',
          },
        });
        assert.ok(entryMatches(entry, media.id), 'Synthetic entry creation mismatch');
        created = true;
      }
      if (fail) throw new Error('Injected database rollback after media and entry');
    } catch (error) {
      try {
        await payload.db.rollbackTransaction(tx);
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], 'Media transaction rollback unknown');
      }
      throw error;
    }
    try {
      await payload.db.commitTransaction(tx);
    } catch (error) {
      try {
        await payload.db.rollbackTransaction(tx);
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Media commit unknown; cleanup failed');
      }
      throw new Error('Media commit unknown; reconcile before retry', { cause: error });
    }
    const persistedMedia = await find('media');
    const persistedEntries = await find('entries');
    assert.equal(persistedMedia.length, 1);
    assert.equal(persistedEntries.length, 1);
    assert.equal(persistedMedia[0].id, media.id);
    assert.equal(persistedEntries[0].id, entry.id);
    assert.ok(mediaMatches(persistedMedia[0]));
    assert.ok(entryMatches(persistedEntries[0], media.id));
    assert.deepEqual(await reconcile(), {
      verified: [filename],
      missing: [],
      conflicting: [],
      orphaned: [],
      unexpected: [],
    });
    return { created, storage: object.state, mediaId: media.id, entryId: entry.id };
  };

  assert.deepEqual(await counts(), [0, 0, 0, 0]);
  await assert.rejects(run(true), /Injected database rollback/);
  assert.deepEqual(await counts(), [0, 0, 0, 0], 'Rollback must include versions');
  assert.deepEqual(await reconcile(), {
    verified: [],
    missing: [],
    conflicting: [],
    orphaned: [filename],
    unexpected: [],
  });
  const recovered = await run();
  assert.equal(recovered.created, true);
  assert.equal(recovered.storage, 'unchanged');
  const first = await counts();
  assert.equal(first[0], 1);
  assert.equal(first[1], 1);
  assert.ok(first[2] >= 1 && first[3] >= 1);
  assert.deepEqual(await run(), { ...recovered, created: false });
  assert.deepEqual(await counts(), first, 'Replay must not create versions');
  assert.deepEqual(readFileSync(join(root, filename)), bytes);
  // Preserve a real editorial divergence; no automatic overwrite.
  await payload.update({
    collection: 'media',
    id: recovered.mediaId,
    ...options,
    data: { title: 'Synthetic editorial change' },
  });
  const edited = await counts();
  await assert.rejects(run(), /Synthetic media conflict/);
  assert.deepEqual(await counts(), edited);
  assert.equal((await find('media'))[0].title, 'Synthetic editorial change');
  assert.deepEqual(readFileSync(join(root, filename)), bytes);
  console.log('Synthetic media: one object, one media draft, one entry draft.');
  console.log('Rollback, orphan reconciliation, recovery, replay and editorial conflict passed.');
} finally {
  await payload.destroy();
}
