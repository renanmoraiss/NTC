import { createHash } from 'node:crypto';
import { fingerprint } from './canonical-fingerprint.mts';
import { classifyManagedDraft } from './institutional-import.mts';
import { projectPersistedDocument } from './persisted-projection.mts';
import { storeProofMedia } from './media-storage-proof.mts';
import {
  array,
  check,
  positive,
  prepareReviewedBatch,
  resolveData,
} from './native-import-validation.mts';

type Row = Record<string, unknown>;
type Definitions = Parameters<typeof prepareReviewedBatch>[0] &
  Parameters<typeof projectPersistedDocument>[2];
type Reviewed = Parameters<typeof prepareReviewedBatch>[1];
type ReviewedRecord = Reviewed[number];
type StoredMedia = Awaited<ReturnType<typeof storeProofMedia>>;
type MediaFile = StoredMedia & { data: Buffer };
type MediaOptions = {
  readMedia?: (path: string) => unknown | Promise<unknown>;
  storageDir?: string;
  sharp?: Parameters<typeof storeProofMedia>[4];
};
type Transaction = string | number;
type Request = { transactionID: Transaction };
type Query = { collection: string; depth: 0; overrideAccess: true; req?: Request };
type PayloadPort = {
  db: {
    beginTransaction: () => Promise<Transaction | null | undefined>;
    rollbackTransaction: (tx: Transaction) => Promise<unknown>;
    commitTransaction: (tx: Transaction) => Promise<unknown>;
  };
  findByID: (query: Query & { id: number }) => Promise<Row>;
  find: (query: Query & {
    where: Record<string, { equals: string }>;
    limit: 2;
    draft?: true;
  }) => Promise<{ docs: Row[]; totalDocs: number }>;
  create: (query: Query & {
    draft?: true;
    data: Row;
    file?: { data: Buffer; name: string; mimetype: string; size: number };
  }) => Promise<Row>;
};
type ImageMetadata = Pick<StoredMedia, 'mime' | 'bytes' | 'width' | 'height'>;

const provenance = 'import-provenance';
// Internal, offline migration utility. Input must be explicitly reviewed by the operator.
// A JSON file, digest, candidate batch or native user ID alone is NOT authorization.
// No HTTP entry point; never use in an untrusted request. Native users are the only owners.
// The calling CLI must enforce the approved target, permissions and maintenance window.
export async function writeReviewedDrafts(
  payload: PayloadPort,
  definitions: Definitions,
  reviewed: Reviewed,
  ownerId: unknown,
  { readMedia, storageDir, sharp }: MediaOptions = {},
) {
  check(positive(ownerId));
  const owner = ownerId;
  const files = new Map<string, MediaFile>();
  // The same normalizer used for persisted snapshots validates the intended complete data.
  // Missing optional values become null/[]; no defaults may silently replace required fields.
  function expected(
    record: ReviewedRecord,
    data: Row,
    docId: number,
    file: ImageMetadata | null,
    focal: number | null = 50,
    url: string | null = null,
  ) {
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
  const records = prepareReviewedBatch(
    definitions,
    reviewed,
    ownerId,
    { readMedia, storageDir, sharp },
    expected,
  );
  async function nativeOwner(req: Request | undefined) {
    const user = await payload.findByID({
      collection: 'users',
      id: owner,
      depth: 0,
      overrideAccess: true,
      req,
    });
    check(
      user?.id === owner &&
        user.status === 'active' &&
        typeof user.role === 'string' &&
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
      check(readMedia && storageDir !== undefined && sharp && typeof r.fields.sourcePath === 'string');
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
  async function find(collection: string, field: string, value: string, req?: Request) {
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
  const ids = new Map<string, number>();
  const rowIds = new Map<string, number>();
  async function inspect(r: ReviewedRecord, data: Row, req: Request | undefined, create: boolean) {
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
      check(req, 'Transactions required');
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
      check(docs.length === 1 && docs[0]?.id === doc.id, 'Migration create not confirmed');
      created = true;
    }
    check(docs.length === 1, 'Missing or conflicting migration document');
    const doc = docs[0];
    check(doc, 'Missing or conflicting migration document');
    const projected = projectPersistedDocument(r.collection, doc, definitions);
    let focal: number | null = null;
    let url: string | null = null;
    if (file) {
      const p = projected.projectedData;
      check(
        (p.focalX === null && p.focalY === null) || (p.focalX === 50 && p.focalY === 50),
        'Unexpected native upload focal point',
      );
      check(
        p.thumbnailURL === null && (p.url === null || p.url === '/api/media/file/' + r.lookup.value),
        'Unexpected native upload URL',
      );
      focal = p.focalX;
      url = p.url;
    }
    const expectedData = expected(r, data, projected.id, file ?? null, focal, url);
    check(
      projected.status === 'draft' &&
        projected.lookupValue === r.lookup.value &&
        fingerprint(projected.projectedData) === fingerprint(expectedData),
      'Persisted content differs from reviewed data',
    );
    const dataFingerprint = fingerprint(expectedData);
    const physicalKey = r.collection + ':' + projected.id;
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
          documentId: projected.id,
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
    check(row && positive(row.id) && row.physicalKey === physicalKey, 'Physical provenance mismatch');
    const reverse = await find(provenance, 'physicalKey', physicalKey, req);
    check(
      reverse.length === 1 && fingerprint(reverse[0]) === fingerprint(row),
      'Reverse provenance conflict',
    );
    return { id: projected.id, rowId: row.id, created };
  }
  const tx = await payload.db.beginTransaction();
  check(tx != null, 'Transactions required');
  const req = { transactionID: tx };
  let created = 0;
  try {
    await nativeOwner(req);
    for (const r of records) {
      const result = await inspect(r, resolveData(r, owner, ids), req, true);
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
      const observed = await inspect(r, resolveData(r, owner, ids), undefined, false);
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
