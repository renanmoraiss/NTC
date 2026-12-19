import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingerprint } from './payload-contract.mts';
import { buildImportPreflight } from './import-preflight.mjs';

const media = 'media:fixture';
const entry = 'entries:fixture';
const service = 'services:fixture';
function fixture() {
  const operations = [
    [media, 'media', [], null],
    [entry, 'entries', [media], 'entry'],
    [service, 'services', [entry], 'service'],
  ].map(([id, collection, dependencies, lookup]) => ({
    id,
    collection,
    source: id,
    sourceFingerprint: fingerprint(id),
    candidateFingerprint: fingerprint([id]),
    lookup: { field: collection === 'media' ? 'filename' : 'slug', value: lookup },
    fields: { title: 'Not included in preflight' },
    dependencies,
    media: collection === 'media' ? { sha256: 'a'.repeat(64), bytes: 20, mime: 'image/gif' } : null,
    pending: ['owner'],
    blockers: ['not-authorized-for-write'],
    identityStatus: 'pending-review',
    state: 'blocked',
  }));
  const proposals = operations.map((op) => ({
    id: op.id,
    source: op.source,
    sourceFingerprint: op.sourceFingerprint,
    candidateFingerprint: op.candidateFingerprint,
    status: op.identityStatus,
    ...(op.collection === 'media'
      ? {
          kind: 'media',
          proposedFilename: null,
          byteDigest: op.media.sha256,
          bytes: op.media.bytes,
          mime: op.media.mime,
          blockers: ['format-incompatible', 'rights-authorization'],
        }
      : { kind: 'existing-source-slug', proposedSlug: op.lookup.value }),
  }));
  const contractFingerprint = fingerprint('fixture-contract');
  const identities = {
    readyForImport: false,
    summary: { authorized: 0 },
    contractFingerprint,
    proposals,
    proposalFingerprint: fingerprint(proposals),
  };
  const body = {
    schemaVersion: 1,
    readyForImport: false,
    schemaFingerprint: fingerprint('schema'),
    contractFingerprint,
    proposalFingerprint: identities.proposalFingerprint,
    operations,
    unresolved: [{ record: entry }],
    deferred: [{ key: 'archive' }],
    globalBlockers: ['mandatory-ci-pending'],
  };
  return {
    batch: {
      ...body,
      batchFingerprint: fingerprint(body),
      summary: { records: 3, blocked: 3, authorized: 0 },
    },
    identities,
  };
}
function run(f) {
  return buildImportPreflight(f.batch, f.identities);
}
function rehash(f) {
  f.identities.proposalFingerprint = fingerprint(f.identities.proposals);
  f.batch.proposalFingerprint = f.identities.proposalFingerprint;
  const { summary, batchFingerprint, ...body } = f.batch;
  f.batch.batchFingerprint = fingerprint(body);
}
test('read-only report is deterministic and preserves original evidence and blockers', () => {
  const f = fixture();
  const before = structuredClone(f);
  const report = run(f);
  assert.deepEqual(f, before);
  assert.deepEqual(run(f), report);
  assert.equal(report.readyForImport, false);
  assert.equal(report.summary.authorized, 0);
  assert.equal(report.summary.blocked, 3);
  assert.equal(report.summary.records, 3);
  assert.deepEqual(report.globalBlockers, ['mandatory-ci-pending']);
  const { preflightFingerprint, ...body } = report;
  assert.equal(fingerprint(body), preflightFingerprint);
  assert.ok(!JSON.stringify(report).includes('Not included in preflight'));
});
test('proposal-only media blocker reaches every transitive dependent', () => {
  const report = run(fixture());
  assert.equal(report.summary.incompatibleMedia, 1);
  assert.deepEqual(report.records[2].blockedDependencies, [entry, media]);
  assert.equal(report.summary.recordsWithBlockedDependencies, 2);
  assert.deepEqual(
    report.reasons.find((r) => r.code === 'proposal:format-incompatible'),
    { code: 'proposal:format-incompatible', directRecords: 1, affectedRecords: 3 },
  );
});
test('counts unique reasons, collections and unresolved/deferred evidence', () => {
  const f = fixture();
  f.batch.operations[0].pending.push('owner');
  rehash(f);
  const r = run(f);
  assert.equal(r.summary.recordsWithPendingFields, 3);
  assert.equal(
    r.collections.reduce((sum, x) => sum + x.records, 0),
    3,
  );
  assert.deepEqual(
    r.reasons.find((x) => x.code === 'pending:owner'),
    { code: 'pending:owner', directRecords: 3, affectedRecords: 3 },
  );
  assert.equal(r.summary.unresolved, 1);
  assert.equal(r.summary.deferred, 1);
  assert.equal(r.unresolvedFingerprint, fingerprint(f.batch.unresolved));
  assert.equal(r.deferredFingerprint, fingerprint(f.batch.deferred));
});
test('tampered batch or proposal without matching hashes is refused', () => {
  const f = fixture();
  f.batch.operations[0].pending = [];
  assert.throws(() => run(f));
  const g = fixture();
  g.identities.proposals[0].blockers = [];
  assert.throws(() => run(g));
});
test('proposal mismatch or duplicate identities are refused even after rehash', () => {
  const f = fixture();
  f.identities.proposals[1].candidateFingerprint = 'b'.repeat(64);
  rehash(f);
  assert.throws(() => run(f));
  const g = fixture();
  g.identities.proposals[1] = g.identities.proposals[0];
  rehash(g);
  assert.throws(() => run(g));
});
test('missing or forward dependencies are refused even after rehash', () => {
  const f = fixture();
  f.batch.operations[1].dependencies = ['missing'];
  rehash(f);
  assert.throws(() => run(f));
  const g = fixture();
  g.batch.operations.reverse();
  rehash(g);
  assert.throws(() => run(g));
});
test('conflict-review and missing slug remain explicit non-executable blockers', () => {
  const f = fixture();
  f.identities.proposals[1].status = 'conflict-review';
  f.batch.operations[1].identityStatus = 'conflict-review';
  f.identities.proposals[1].proposedSlug = null;
  f.batch.operations[1].lookup.value = null;
  rehash(f);
  const r = run(f);
  assert.ok(r.records[1].directReasons.includes('identity:conflict-review'));
  assert.ok(r.records[2].affectedReasons.includes('identity:missing-lookup'));
  assert.equal(r.readyForImport, false);
});
test('removal of write blocker and forged authorization fail closed', () => {
  const f = fixture();
  f.batch.operations[1].blockers = [];
  rehash(f);
  assert.throws(() => run(f));
  const g = fixture();
  g.batch.summary.authorized = 1;
  assert.throws(() => run(g));
  const h = fixture();
  h.identities.summary.authorized = 1;
  assert.throws(() => run(h));
});
test('inconsistent media identity or compatibility cannot disappear', () => {
  const f = fixture();
  f.identities.proposals[0].byteDigest = 'c'.repeat(64);
  rehash(f);
  assert.throws(() => run(f));
  const g = fixture();
  g.identities.proposals[0].blockers = [];
  rehash(g);
  assert.throws(() => run(g));
});
