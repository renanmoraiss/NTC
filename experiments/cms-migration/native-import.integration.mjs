import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { getPayload } from 'payload';
import config from './payload.config.mjs';
import { createContentCollections } from './content-model.mjs';
import { fingerprint } from './payload-contract.mts';
import { compileInstitutionalBatch } from './institutional-import.mts';
import { writeReviewedDrafts } from './native-import.mjs';
import { reconcileProofMedia } from './media-storage-proof.mjs';
import { provenanceCollection } from './provenance-proof.mjs';

// Fixed synthetic fixtures only. No caller-supplied records, institutional data or public API.
assert.equal(process.argv.length, 2);
const schema = createContentCollections();
const bytes = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#336699' } })
  .png()
  .toBuffer();
const digest = createHash('sha256').update(bytes).digest('hex');
const mediaKey = 'synthetic/relation-proof.png';
const filename = `ntc-${fingerprint(mediaKey)}-${digest}.png`;
const cat = 'categories:relation-proof-a';
const cat2 = 'categories:relation-proof-b';
const media = 'media:' + mediaKey;
const entry = 'entries:relation-proof-entry';
const service = 'services:relation-proof-service';
const lab = 'laboratories:relation-proof-lab';
const person = 'people:relation-proof-person';
const partner = 'partners:relation-proof-partner';
const rel = (field, id) => ({
  field,
  collection: id.slice(0, id.indexOf(':')),
  key: id.slice(id.indexOf(':') + 1),
});
const image = { blockType: 'image', alt: 'Synthetic image', caption: 'Synthetic caption' };
const body = (blocks) => ({
  issues: [],
  candidates: blocks.map((fields, index) => ({
    index,
    source: `synthetic/blocks/${index}`,
    fields,
    relations: fields.blockType === 'image' ? [rel('media', media)] : [],
  })),
});
const record = (id, fields, relations = [], blocks = null) => ({
  id,
  source: 'synthetic/' + id,
  candidateFields: fields,
  relations,
  body: blocks,
  pending: ['owner'],
  blockers: ['not-authorized-for-write'],
  fieldIssues: [],
});
const r = (id, fields = {}, relations = [], blocks = null) =>
  record(
    id,
    { slug: id.split(':')[1], title: 'Synthetic ' + id.split(':')[1], ...fields },
    relations,
    blocks,
  );
const records = [
  r(cat),
  r(cat2),
  record(media, {
    title: 'Synthetic image',
    alt: 'Synthetic image',
    sourcePath: mediaKey,
    sourceDigest: digest,
    rights: 'authorized',
  }),
  r(
    entry,
    { kind: 'post', summary: 'Synthetic summary', sourceDate: '2020-01-01' },
    [rel('categories', cat2), rel('categories', cat), rel('cover', media)],
    body([
      {
        blockType: 'paragraph',
        runs: [{ text: 'Synthetic paragraph', format: 'strong', href: '/quem-somos/' }],
      },
      { blockType: 'heading', text: 'Synthetic heading', level: 'h2' },
      {
        blockType: 'list',
        style: 'ordered',
        items: [{ runs: [{ text: 'Synthetic item', format: 'plain' }] }],
      },
      image,
    ]),
  ),
  r(service, { description: 'Synthetic service' }, [rel('page', entry)], body([image])),
  r(lab, { code: 'SYN', description: 'Synthetic laboratory' }, [
    rel('services', service),
    rel('photos', media),
  ]),
  r(
    'equipment:relation-proof-equipment',
    { kind: 'equipment', year: 2020, brand: 'Synthetic brand' },
    [rel('laboratory', lab), rel('photo', media)],
  ),
  r(person, { membership: 'unverified', biography: 'Synthetic biography' }, [
    rel('portrait', media),
  ]),
  r(partner, { description: 'Synthetic partner' }, [rel('logo', media)]),
  r('publications:relation-proof-publication', { year: 2020, citation: 'Synthetic reference' }, [
    rel('people', person),
  ]),
  r('projects:relation-proof-project', { description: 'Synthetic project' }, [
    rel('people', person),
    rel('partners', partner),
    rel('laboratories', lab),
  ]),
];
const contract = {
  readyForImport: false,
  summary: { fieldIssues: 0, blocked: records.length },
  schemaFingerprint: fingerprint('synthetic-schema-v1'),
  identityFingerprint: fingerprint('synthetic-identities-v1'),
  contractFingerprint: fingerprint(records),
  records,
  unresolved: [],
  deferred: [],
  globalBlockers: ['synthetic-only', 'mandatory-ci-pending'],
};
const proposals = records.map((item) => ({
  id: item.id,
  source: item.source,
  sourceFingerprint: fingerprint(item.source),
  candidateFingerprint: fingerprint(item),
  status: 'pending-review',
  ...(item.id === media
    ? {
        kind: 'media',
        proposedFilename: filename,
        byteDigest: digest,
        bytes: bytes.length,
        mime: 'image/png',
      }
    : { kind: 'existing-source-slug', proposedSlug: item.candidateFields.slug }),
}));
const identities = {
  readyForImport: false,
  summary: { authorized: 0 },
  contractFingerprint: contract.contractFingerprint,
  identityFingerprint: contract.identityFingerprint,
  proposals,
  proposalFingerprint: fingerprint(proposals),
};
const batch = compileInstitutionalBatch(contract, identities, schema);
assert.equal(batch.summary.records, 11);
assert.equal(batch.summary.blocked, 11);
assert.equal(batch.summary.authorized, 0);
assert.equal(new Set(batch.operations.map((x) => x.collection)).size, 10);
// This conversion is ONLY for fixed synthetic data defined above; never for institutional batches.
const reviewed = batch.operations.map(
  ({
    id,
    collection,
    lookup,
    fields,
    bindings,
    body,
    media,
    sourceFingerprint,
    candidateFingerprint,
  }) => ({
    id,
    collection,
    lookup,
    fields,
    bindings,
    body: body === null ? null : body.map(({ fields, mediaTarget }) => ({ fields, mediaTarget })),
    media,
    sourceFingerprint,
    candidateFingerprint,
  }),
);
const storageDir = join(import.meta.dirname, 'private-native-import-media');
mkdirSync(storageDir, { mode: 0o700 });
const mediaOptions = {
  storageDir,
  sharp,
  readMedia: async (path) => {
    assert.equal(path, mediaKey);
    return Buffer.from(bytes);
  },
};
const payload = await getPayload({ config });
const opts = { depth: 0, overrideAccess: true, draft: true };
const count = async (collection, versions = false) =>
  (
    await (versions
      ? payload.findVersions({ collection, limit: 1, overrideAccess: true })
      : payload.find({
          collection,
          limit: 1,
          depth: 0,
          overrideAccess: true,
          ...(['users', provenanceCollection].includes(collection) ? {} : { draft: true }),
        }))
  ).totalDocs;
const counts = async () => {
  const result = [];
  for (const { slug } of schema) result.push(await count(slug), await count(slug, true));
  result.push(await count(provenanceCollection));
  return result;
};
let stage = 'empty';
try {
  assert.equal(await count('users'), 0);
  assert.ok((await counts()).every((n) => n === 0));
  const owner = await payload.create({
    collection: 'users',
    data: {
      email: 'native-import-proof@example.invalid',
      password: randomBytes(32).toString('hex'),
      role: 'author',
      status: 'active',
    },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  assert.ok(Number.isSafeInteger(owner.id) && owner.id > 0);
  const run = (client = payload, rows = reviewed, ownerId = owner.id) =>
    writeReviewedDrafts(client, schema, rows, ownerId, mediaOptions);
  stage = 'blocked input';
  await assert.rejects(run(payload, batch.operations), /Invalid reviewed migration data/);
  await assert.rejects(run(payload, reviewed, 0), /Invalid reviewed migration data/);
  const invalid = structuredClone(reviewed);
  invalid.find((x) => x.collection === 'media').fields.rights = 'unverified';
  await assert.rejects(run(payload, invalid), /Media rights or source not reviewed/);
  assert.ok((await counts()).every((n) => n === 0));
  stage = 'rollback';
  const failing = {
    db: payload.db,
    find: payload.find.bind(payload),
    findByID: payload.findByID.bind(payload),
    create: async (options) => {
      if (options.collection === 'projects') throw new Error('Injected migration failure');
      return payload.create(options);
    },
  };
  await assert.rejects(run(failing), /Injected migration failure/);
  assert.ok(
    (await counts()).every((n) => n === 0),
    'Documents, versions and provenance must roll back',
  );
  const expectedFile = { filename, sha256: digest, bytes: bytes.length, mime: 'image/png' };
  const orphan = reconcileProofMedia(storageDir, []);
  assert.deepEqual(orphan.orphaned, [filename]);
  console.log(
    'ROLLBACK INTEGRAL: nenhum documento, versao ou proveniencia residual; arquivo orfao recuperavel',
  );
  stage = 'write';
  assert.deepEqual(await run(), { created: 11, unchanged: 0, verified: 11 });
  const first = await counts();
  for (const [i, def] of schema.entries()) {
    const n = def.slug === 'categories' ? 2 : 1;
    assert.equal(first[2 * i], n);
    assert.ok(first[2 * i + 1] >= n);
  }
  assert.equal(first.at(-1), 11);
  assert.deepEqual(reconcileProofMedia(storageDir, [expectedFile]), {
    verified: [filename],
    missing: [],
    conflicting: [],
    orphaned: [],
    unexpected: [],
  });
  console.log('IMPORTADOR NATIVO: 11 documentos, 10 colecoes, 11 proveniencias; midia verificada');
  stage = 'replay';
  assert.deepEqual(await run(), { created: 0, unchanged: 11, verified: 11 });
  assert.deepEqual(await counts(), first);
  console.log('IDEMPOTENCIA: 11 registros preservados, nenhuma nova versao');
  stage = 'conflict';
  const found = await payload.find({
    collection: 'categories',
    where: { slug: { equals: 'relation-proof-a' } },
    ...opts,
    limit: 2,
  });
  assert.equal(found.totalDocs, 1);
  await payload.update({
    collection: 'categories',
    id: found.docs[0].id,
    ...opts,
    data: { title: 'Synthetic editorial divergence' },
  });
  const edited = await counts();
  await assert.rejects(run(), /Persisted content differs from reviewed data/);
  assert.deepEqual(await counts(), edited);
  const doc = await payload.findByID({ collection: 'categories', id: found.docs[0].id, ...opts });
  assert.equal(doc.title, 'Synthetic editorial divergence');
  console.log('CONFLITO EDITORIAL PRESERVADO; NENHUMA SOBRESCRITA');
  console.log('IMPORTADOR NATIVO APROVADO; IMPORTACOES INSTITUCIONAIS=0');
} catch (error) {
  console.error(
    'FAIL_STAGE=' +
      stage +
      '; ERROR=' +
      (error?.name ?? 'Error') +
      '; CODE=' +
      (error?.code ?? 'none'),
  );
  if (error?.name === 'AssertionError') console.error(String(error.message).slice(0, 1800));
  else console.error(String(error?.message ?? '').slice(0, 300));
  process.exitCode = 1;
} finally {
  await payload.destroy();
}
