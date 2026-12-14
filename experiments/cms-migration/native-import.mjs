import { createHash } from 'node:crypto';
import { fingerprint } from './payload-contract.mjs';
import { classifyManagedDraft } from './institutional-import.mjs';
import { projectPersistedDocument } from './persisted-projection.mjs';
import { storeProofMedia } from './media-storage-proof.mjs';

const provenance = 'import-provenance';
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const hex = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const plain = (value) =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
function check(condition, message = 'Invalid reviewed migration data') {
  if (!condition) throw new Error(message);
}
function exact(value, keys) {
  return (
    plain(value) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      return d && Object.hasOwn(d, 'value');
    })
  );
}
function array(value) {
  return (
    Array.isArray(value) &&
    Object.keys(value).length === value.length &&
    Array.from({ length: value.length }, (_, i) => Object.hasOwn(value, i)).every(Boolean)
  );
}
// Internal, offline migration utility. Input must be explicitly reviewed by the operator.
// A JSON file, digest, candidate batch or native user ID alone is NOT authorization.
// No HTTP entry point; never use in an untrusted request. Native users are the only owners.
// The calling CLI must enforce the approved target, permissions and maintenance window.
export async function writeReviewedDrafts(
  payload,
  definitions,
  reviewed,
  ownerId,
  { readMedia, storageDir, sharp } = {},
) {
  check(positive(ownerId) && array(reviewed) && reviewed.length > 0 && reviewed.length <= 1000);
  check(
    array(definitions) &&
      definitions.length === 10 &&
      new Set(definitions.map((x) => x.slug)).size === 10,
  );
  const records = structuredClone(reviewed);
  const schema = new Map(definitions.map((x) => [x.slug, x]));
  const seen = new Map();
  const lookups = new Set();
  const files = new Map();
  const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
  function resolveData(record, owner, ids) {
    const data = { ...structuredClone(record.fields), owner };
    for (const binding of record.bindings) {
      const targets = binding.targets.map((id) => {
        check(positive(ids.get(id)), 'Missing migration dependency');
        return ids.get(id);
      });
      data[binding.field] = binding.many ? targets : targets[0];
    }
    if (record.body !== null)
      data.body = record.body.map((block) => ({
        ...structuredClone(block.fields),
        ...(block.mediaTarget === null ? {} : { media: ids.get(block.mediaTarget) }),
      }));
    return data;
  }
  // The same normalizer used for persisted snapshots validates the intended complete data.
  // Missing optional values become null/[]; no defaults may silently replace required fields.
  function expected(record, data, docId, file, focal = 50, url = null) {
    return projectPersistedDocument(
      record.collection,
      {
        ...data,
        id: docId,
        _status: 'draft',
        ...(file
          ? {
              filename: record.lookup.value,
              mimeType: file.mime,
              filesize: file.bytes,
              width: file.width,
              height: file.height,
              focalX: focal,
              focalY: focal,
              url,
              thumbnailURL: null,
            }
          : {}),
      },
      definitions,
    ).projectedData;
  }
  for (const r of records) {
    check(
      exact(r, [
        'id',
        'collection',
        'lookup',
        'fields',
        'bindings',
        'body',
        'media',
        'sourceFingerprint',
        'candidateFingerprint',
      ]),
    );
    const definition = schema.get(r.collection);
    check(
      definition &&
        typeof r.id === 'string' &&
        r.id.startsWith(r.collection + ':') &&
        r.id.length <= 600 &&
        r.id.length > r.collection.length + 1 &&
        !seen.has(r.id),
    );
    check(hex(r.sourceFingerprint) && hex(r.candidateFingerprint));
    const isMedia = r.collection === 'media';
    check(
      exact(r.lookup, ['field', 'value']) &&
        r.lookup.field === (isMedia ? 'filename' : 'slug') &&
        typeof r.lookup.value === 'string' &&
        r.lookup.value.length > 0,
    );
    const lookupKey = r.collection + ':' + r.lookup.value;
    check(!lookups.has(lookupKey));
    lookups.add(lookupKey);
    check(plain(r.fields) && array(r.bindings));
    for (const key of Object.keys(r.fields)) {
      const field = definition.fields.find((x) => x.name === key);
      check(
        field &&
          !['owner', 'id', '_status'].includes(key) &&
          ['text', 'textarea', 'email', 'date', 'number', 'select'].includes(field.type),
      );
    }
    if (!isMedia) check(r.fields.slug === r.lookup.value && r.media === null);
    const fields = new Set();
    for (const b of r.bindings) {
      check(
        exact(b, ['field', 'many', 'targets']) &&
          b.field !== 'owner' &&
          !fields.has(b.field) &&
          array(b.targets) &&
          b.targets.length > 0 &&
          new Set(b.targets).size === b.targets.length,
      );
      const field = definition.fields.find((x) => x.name === b.field);
      check(
        field &&
          ['relationship', 'upload'].includes(field.type) &&
          b.many === (field.hasMany === true) &&
          (b.many || b.targets.length === 1),
      );
      check(b.targets.every((id) => seen.get(id)?.collection === field.relationTo));
      fields.add(b.field);
    }
    if (r.body !== null) {
      check(array(r.body));
      const field = definition.fields.find((x) => x.name === 'body' && x.type === 'blocks');
      check(field);
      for (const b of r.body) {
        check(
          exact(b, ['fields', 'mediaTarget']) &&
            plain(b.fields) &&
            !Object.hasOwn(b.fields, 'media') &&
            !Object.hasOwn(b.fields, 'id'),
        );
        check(field.blocks.some((x) => x.slug === b.fields.blockType));
        check(
          b.fields.blockType === 'image'
            ? seen.get(b.mediaTarget)?.collection === 'media'
            : b.mediaTarget === null,
        );
      }
    }
    if (isMedia) {
      check(
        exact(r.media, ['sha256', 'bytes', 'mime']) &&
          hex(r.media.sha256) &&
          positive(r.media.bytes) &&
          Object.hasOwn(extension, r.media.mime),
      );
      check(
        typeof r.fields.sourcePath === 'string' &&
          r.fields.sourcePath.length > 0 &&
          r.fields.rights === 'authorized',
        'Media rights or source not reviewed',
      );
      check(
        r.lookup.value ===
          `ntc-${fingerprint(r.fields.sourcePath)}-${r.media.sha256}.${extension[r.media.mime]}`,
      );
      check(
        typeof readMedia === 'function' &&
          typeof storageDir === 'string' &&
          typeof sharp === 'function',
      );
    }
    // Validate using placeholders for already ordered relations, before any storage or DB write.
    const fake = new Map([...seen.keys()].map((id, index) => [id, index + 1]));
    expected(
      r,
      resolveData(r, ownerId, fake),
      1,
      isMedia ? { ...r.media, width: 1, height: 1 } : null,
    );
    seen.set(r.id, r);
  }
  async function nativeOwner(req) {
    const user = await payload.findByID({
      collection: 'users',
      id: ownerId,
      depth: 0,
      overrideAccess: true,
      req,
    });
    check(
      user?.id === ownerId &&
        user.status === 'active' &&
        ['administrator', 'editor', 'author'].includes(user.role),
      'Native editorial owner unavailable',
    );
  }
  // Check the native owner before storing media and again within the write transaction.
  await nativeOwner(undefined);
  // Immutable files are promoted before SQL. On rollback an orphan may remain; do not delete
  // automatically. The existing media reconciliation procedure reports these safely.
  for (const r of records)
    if (r.media) {
      const bytes = await readMedia(r.fields.sourcePath);
      check(
        Buffer.isBuffer(bytes) &&
          bytes.length === r.media.bytes &&
          createHash('sha256').update(bytes).digest('hex') === r.media.sha256,
        'Media bytes differ from reviewed source',
      );
      const copy = Buffer.from(bytes);
      const meta = await storeProofMedia(storageDir, r.lookup.value, copy, r.media.mime, sharp);
      check(
        meta.sha256 === r.media.sha256 &&
          meta.bytes === r.media.bytes &&
          meta.mime === r.media.mime,
      );
      files.set(r.id, { ...meta, data: copy });
    }
  async function find(collection, field, value, req) {
    const result = await payload.find({
      collection,
      where: { [field]: { equals: value } },
      limit: 2,
      depth: 0,
      overrideAccess: true,
      ...(collection === provenance ? {} : { draft: true }),
      ...(req ? { req } : {}),
    });
    check(
      array(result.docs) && result.docs.length === result.totalDocs && result.docs.length <= 1,
      'Ambiguous migration identity',
    );
    return result.docs;
  }
  const ids = new Map();
  const rowIds = new Map();
  async function inspect(r, data, req, create) {
    const file = files.get(r.id);
    let docs = await find(r.collection, r.lookup.field, r.lookup.value, req);
    let rows = await find(provenance, 'logicalKey', r.id, req);
    const operationFingerprint = fingerprint({
      domain: 'ntc-native-migration-v1',
      record: r,
      ownerId,
    });
    let created = false;
    if (!docs.length && !rows.length && create) {
      const doc = await payload.create({
        collection: r.collection,
        depth: 0,
        overrideAccess: true,
        draft: true,
        req,
        data: { ...data, _status: 'draft' },
        ...(file
          ? {
              file: {
                data: Buffer.from(file.data),
                name: r.lookup.value,
                mimetype: file.mime,
                size: file.bytes,
              },
            }
          : {}),
      });
      docs = await find(r.collection, r.lookup.field, r.lookup.value, req);
      check(docs.length === 1 && docs[0].id === doc.id, 'Migration create not confirmed');
      created = true;
    }
    check(docs.length === 1, 'Missing or conflicting migration document');
    const doc = docs[0];
    const projected = projectPersistedDocument(r.collection, doc, definitions);
    let focal = null;
    let url = null;
    if (file) {
      const p = projected.projectedData;
      check(
        (p.focalX === null && p.focalY === null) || (p.focalX === 50 && p.focalY === 50),
        'Unexpected native upload focal point',
      );
      check(
        p.thumbnailURL === null && [null, '/api/media/file/' + r.lookup.value].includes(p.url),
        'Unexpected native upload URL',
      );
      focal = p.focalX;
      url = p.url;
    }
    const expectedData = expected(r, data, doc.id, file, focal, url);
    check(
      projected.status === 'draft' &&
        projected.lookupValue === r.lookup.value &&
        fingerprint(projected.projectedData) === fingerprint(expectedData),
      'Persisted content differs from reviewed data',
    );
    const dataFingerprint = fingerprint(expectedData);
    const physicalKey = r.collection + ':' + doc.id;
    if (created) {
      check(
        !(await find(provenance, 'physicalKey', physicalKey, req)).length,
        'Physical provenance conflict',
      );
      await payload.create({
        collection: provenance,
        depth: 0,
        overrideAccess: true,
        req,
        data: {
          logicalKey: r.id,
          physicalKey,
          contentCollection: r.collection,
          documentId: doc.id,
          operationFingerprint,
          dataFingerprint,
        },
      });
      rows = await find(provenance, 'logicalKey', r.id, req);
    }
    const [row] = rows;
    const normalized = rows.map((v) => ({
      id: v.logicalKey,
      collection: v.contentCollection,
      documentId: v.documentId,
      operationFingerprint: v.operationFingerprint,
      dataFingerprint: v.dataFingerprint,
    }));
    check(
      classifyManagedDraft(
        {
          id: r.id,
          collection: r.collection,
          lookup: r.lookup,
          operationFingerprint,
          dataFingerprint,
        },
        [projected],
        normalized,
      ) === 'same-candidate',
      'Managed provenance conflict',
    );
    check(positive(row.id) && row.physicalKey === physicalKey, 'Physical provenance mismatch');
    const reverse = await find(provenance, 'physicalKey', physicalKey, req);
    check(
      reverse.length === 1 && fingerprint(reverse[0]) === fingerprint(row),
      'Reverse provenance conflict',
    );
    return { id: doc.id, rowId: row.id, created };
  }
  const tx = await payload.db.beginTransaction();
  check(tx != null, 'Transactions required');
  const req = { transactionID: tx };
  let created = 0;
  try {
    await nativeOwner(req);
    for (const r of records) {
      const result = await inspect(r, resolveData(r, ownerId, ids), req, true);
      ids.set(r.id, result.id);
      rowIds.set(r.id, result.rowId);
      if (result.created) created++;
    }
  } catch (error) {
    try {
      await payload.db.rollbackTransaction(tx);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'Migration rollback not confirmed');
    }
    throw error;
  }
  try {
    await payload.db.commitTransaction(tx);
  } catch (error) {
    throw new Error('Migration commit unknown; reconcile before retry', { cause: error });
  }
  try {
    // Independent post-commit read; failure does not trigger a blind write retry.
    for (const r of records) {
      const observed = await inspect(r, resolveData(r, ownerId, ids), undefined, false);
      check(
        observed.id === ids.get(r.id) && observed.rowId === rowIds.get(r.id),
        'Persisted migration identity changed',
      );
    }
  } catch (error) {
    throw new Error('Migration commit not independently confirmed; reconcile before retry', {
      cause: error,
    });
  }
  return { created, unchanged: records.length - created, verified: records.length };
}
